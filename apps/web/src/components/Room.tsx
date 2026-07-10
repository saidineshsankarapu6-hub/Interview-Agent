import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl } from "../lib/config";
import { useMic } from "../hooks/useMic";
import { RoomSocket, type Evaluation, type RoomMessage, type RoomState } from "../lib/rooms";
import { MeshAudio } from "../lib/webrtc";

const TILE_COLORS = ["#818cf8", "#34d399", "#fcd34d", "#f472b6", "#22d3ee", "#fb923c", "#a78bfa", "#4ade80"];
function colorFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

export function Room({ code, name, onExit }: { code: string; name: string; onExit: () => void }) {
  const [state, setState] = useState<RoomState | null>(null);
  const [you, setYou] = useState<{ name: string; is_host: boolean; id: string }>({ name, is_host: false, id: "" });
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [ended, setEnded] = useState<{ evals: Evaluation[]; summary: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceReady, setVoiceReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [modSpeaking, setModSpeaking] = useState(false);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const [showCaptions, setShowCaptions] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [recording, setRecording] = useState(false);
  const [input, setInput] = useState("");
  const [copied, setCopied] = useState(false);
  // Remote audio streams MUST live in state — a ref doesn't re-render, so the
  // <audio> sink for an incoming peer would never mount (the joiner then can't
  // hear anyone even though the host can hear them).
  const [remoteStreams, setRemoteStreams] = useState<{ pid: string; stream: MediaStream }[]>([]);
  const recordingRef = useRef(false);
  const pendingModRef = useRef<(() => void) | null>(null); // moderator line blocked by autoplay
  const modUntilRef = useRef(0); // serialise moderator playback (audioCtx time)

  const sockRef = useRef<RoomSocket | null>(null);
  const meshRef = useRef<MeshAudio | null>(null);
  const mutedRef = useRef(false);
  const statusRef = useRef("lobby");
  const mountedRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, { an: AnalyserNode; data: Uint8Array<ArrayBuffer>; name: string }>>(
    new Map(),
  );
  const peerNameRef = useRef<Map<string, string>>(new Map());
  const peersRef = useRef<{ id: string; name: string }[]>([]);
  const voiceReadyRef = useRef(false);

  const mic = useMic(() => {});

  const playMod = useCallback(async (text: string) => {
    try {
      const res = await fetch(apiUrl("/api/tts"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) return;
      const { audioBase64 } = (await res.json()) as { audioBase64: string };
      const ctx = (audioCtxRef.current ??= new AudioContext());
      // Decode to a buffer and play via a BufferSource — far more reliable than
      // an <audio> data-URI, which stalls / drops the moderator mid-sentence.
      const bin = atob(audioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      let buf: AudioBuffer;
      try {
        buf = await ctx.decodeAudioData(bytes.buffer);
      } catch {
        return;
      }
      const playBuf = () => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        setModSpeaking(true);
        src.onended = () => setModSpeaking(false);
        const startAt = Math.max(ctx.currentTime, modUntilRef.current);
        src.start(startAt);
        modUntilRef.current = startAt + buf.duration;
      };
      if (ctx.state === "suspended") {
        try {
          await ctx.resume();
        } catch {
          /* ignore */
        }
      }
      if (ctx.state === "running") {
        playBuf();
      } else {
        // Still blocked (a joiner who hasn't interacted) — play on first gesture.
        pendingModRef.current = playBuf;
      }
    } catch {
      setModSpeaking(false);
    }
  }, []);

  // Push-to-talk: record ONE deliberate utterance, transcribe it, contribute it.
  // (Continuous open-mic was capturing background/echo and feeding Whisper noise.)
  const recordOne = useCallback(() => {
    if (recordingRef.current || statusRef.current !== "active") return;
    recordingRef.current = true;
    setRecording(true);
    mic.listen(
      (text) => {
        if (text) sockRef.current?.contribute(text);
        recordingRef.current = false;
        setRecording(false);
      },
      { requireSpeech: true }, // only send if you actually spoke (no silent-tap hallucinations)
    );
  }, [mic]);

  const joinVoice = useCallback(async () => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const ok = await mesh.start();
    if (!ok) {
      setError("Mic blocked — enable it (needs HTTPS) to talk. You can still type.");
      return;
    }
    setVoiceReady(true);
    voiceReadyRef.current = true;
    // local speaking analyser
    const stream = mesh.getLocalStream();
    if (stream) addAnalyser("me", stream, you.name);
    mesh.syncPeers(peersRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [you.name]);

  const addAnalyser = (key: string, stream: MediaStream, who: string) => {
    const ctx = (audioCtxRef.current ??= new AudioContext());
    if (analysersRef.current.has(key)) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      analysersRef.current.set(key, { an, data: new Uint8Array(an.frequencyBinCount), name: who });
    } catch {
      /* ignore */
    }
  };

  // socket lifecycle
  useEffect(() => {
    mountedRef.current = true;
    const mesh = new MeshAudio(
      (to, data) => sockRef.current?.rtc(to, data),
      (pid, stream) => {
        addAnalyser(pid, stream, peerNameRef.current.get(pid) || "Guest");
        setRemoteStreams((prev) => [...prev.filter((s) => s.pid !== pid), { pid, stream }]);
      },
      (pid) => {
        analysersRef.current.delete(pid);
        setRemoteStreams((prev) => prev.filter((s) => s.pid !== pid));
      },
    );
    meshRef.current = mesh;

    const sock = new RoomSocket(code, name, {
      onWelcome: (y) => {
        setYou(y);
        mesh.setMyId(y.id);
      },
      onState: (s) => {
        setState(s);
        statusRef.current = s.status;
        peersRef.current = s.peers;
        s.peers.forEach((p) => peerNameRef.current.set(p.id, p.name));
        if (voiceReadyRef.current) mesh.syncPeers(s.peers);
        else if (s.status === "active") joinVoice(); // auto-join voice when it starts
      },
      onHistory: (t) => setMessages(t),
      onMessage: (m) => {
        setThinking(false);
        setMessages((prev) => [...prev, m]);
        if (m.role === "moderator") playMod(m.text);
      },
      onThinking: () => setThinking(true),
      onEnded: (evals, summary, transcript) => {
        setThinking(false);
        if (transcript) setMessages(transcript);
        setEnded({ evals, summary });
        statusRef.current = "ended";
      },
      onRtc: (from, data) => mesh.handleSignal(from, data as never),
      onError: (d) => setError(d),
    });
    sock.connect();
    sockRef.current = sock;
    return () => {
      mountedRef.current = false;
      sock.close();
      mesh.close();
      audioCtxRef.current?.close().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, name]);

  // speaking-level polling — sampled ~8×/s, and we only re-render when the set
  // of speakers actually changes (avoids 60fps state churn that glitches audio).
  useEffect(() => {
    let prevKey = "";
    const id = setInterval(() => {
      const sp = new Set<string>();
      for (const v of analysersRef.current.values()) {
        v.an.getByteTimeDomainData(v.data);
        let sum = 0;
        for (let i = 0; i < v.data.length; i++) {
          const d = (v.data[i] - 128) / 128;
          sum += d * d;
        }
        if (Math.sqrt(sum / v.data.length) > 0.045) sp.add(v.name);
      }
      const key = [...sp].sort().join("|");
      if (key !== prevKey) {
        prevKey = key;
        setSpeaking(sp);
      }
    }, 120);
    return () => clearInterval(id);
  }, []);

  // Browsers block audio autoplay until the user interacts with the page. A
  // joiner who just followed the invite link may have no gesture yet, so kick
  // playback on the first interaction — covers both the remote peer <audio>
  // sinks and the moderator TTS that plays afterwards.
  useEffect(() => {
    const kick = () => {
      audioCtxRef.current?.resume().catch(() => {});
      document.querySelectorAll("audio").forEach((a) => a.play().catch(() => {}));
      if (pendingModRef.current) {
        const play = pendingModRef.current;
        pendingModRef.current = null;
        play();
      }
    };
    window.addEventListener("pointerdown", kick);
    window.addEventListener("keydown", kick);
    return () => {
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
    };
  }, []);

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    mutedRef.current = m;
    meshRef.current?.setMuted(m);
  };

  const send = () => {
    const t = input.trim();
    if (!t) return;
    sockRef.current?.contribute(t);
    setInput("");
  };

  const shareLink = `${location.origin}${location.pathname}?room=${code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const status = state?.status ?? "lobby";
  const participants = state?.participants ?? [];
  const lastModLine = [...messages].reverse().find((m) => m.role === "moderator");

  return (
    <div className="aurora flex h-full w-full flex-col text-slate-100">
      {/* remote audio sinks */}
      {remoteStreams.map(({ pid, stream }) => (
        <audio
          key={pid}
          autoPlay
          playsInline
          ref={(el) => {
            if (el && el.srcObject !== stream) {
              el.srcObject = stream;
              el.play().catch(() => {});
            }
          }}
        />
      ))}

      {/* Header */}
      <header className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Live room · {code}</div>
          <div className="truncate text-sm font-semibold">{state?.topic || "Loading…"}</div>
        </div>
        <button onClick={copy} className="glass shrink-0 rounded-lg px-3 py-1.5 text-xs hover:text-white">
          {copied ? "Copied!" : "🔗 Invite"}
        </button>
      </header>

      {error && <div className="mx-4 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">{error}</div>}

      {/* Body */}
      {status === "lobby" && !ended ? (
        <Lobby code={code} isHost={you.is_host} onStart={() => sockRef.current?.start()} onCopy={copy} copied={copied} />
      ) : ended ? (
        <Results evals={ended.evals} summary={ended.summary} you={you.name} onExit={onExit} />
      ) : (
        <>
          {/* Meeting grid */}
          <div className="grid flex-1 content-center gap-3 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Tile name="David" sub="Moderator" color="#a5b4fc" speaking={modSpeaking || thinking} isMod />
            {participants.map((p) => (
              <Tile
                key={p}
                name={p}
                sub={p === you.name ? "You" : p === state?.host ? "Host" : "Participant"}
                color={colorFor(p)}
                speaking={speaking.has(p)}
                muted={p === you.name && muted}
              />
            ))}
          </div>

          {/* Live caption */}
          {lastModLine && (
            <div className="mx-auto mb-2 max-w-2xl px-4">
              <div className="glass rounded-full px-4 py-2 text-center text-sm text-slate-200">
                <span className="font-semibold text-indigo-300">David:</span> {lastModLine.text}
              </div>
            </div>
          )}

          {/* Chat drawer */}
          {showChat && (
            <div className="border-t border-white/10 p-3">
              <div className="flex items-end gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder="Type a point (or just talk)…"
                  className="flex-1 rounded-xl border border-white/10 bg-black/30 p-2.5 text-sm outline-none focus:border-indigo-400/70"
                />
                <button onClick={send} className="btn-gradient rounded-xl px-4 py-2.5 text-sm font-semibold text-white">
                  Send
                </button>
              </div>
            </div>
          )}

          {/* Captions panel */}
          {showCaptions && (
            <div className="max-h-48 overflow-y-auto border-t border-white/10 p-3 text-sm">
              {messages.map((m, i) => {
                const isMod = m.role === "moderator";
                return (
                  <div key={i} className="py-0.5">
                    <span className={`mr-2 text-xs font-semibold ${isMod ? "text-indigo-300" : "text-slate-400"}`}>
                      {isMod ? "David" : m.speaker}
                    </span>
                    <span className="text-slate-200">{m.text}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Control bar */}
          <div className="flex flex-wrap items-center justify-center gap-2 border-t border-white/10 p-3">
            <button
              onClick={recordOne}
              disabled={recording}
              className={`rounded-full px-5 py-2.5 text-sm font-semibold text-white transition ${
                recording ? "animate-pulse bg-emerald-500" : "btn-gradient"
              }`}
            >
              {recording ? "🎙️ Listening… speak now" : "🎤 Tap to speak"}
            </button>
            {voiceReady ? (
              <CtrlBtn onClick={toggleMute} active={!muted} danger={muted} label={muted ? "Unmute" : "Mute"}>
                {muted ? "🔇" : "🎙️"}
              </CtrlBtn>
            ) : (
              <button onClick={joinVoice} className="glass rounded-full px-4 py-2.5 text-sm font-medium">
                🔊 Join audio
              </button>
            )}
            <CtrlBtn onClick={() => setShowCaptions((v) => !v)} active={showCaptions} label="Captions">
              CC
            </CtrlBtn>
            <CtrlBtn onClick={() => setShowChat((v) => !v)} active={showChat} label="Chat">
              💬
            </CtrlBtn>
            {you.is_host && (
              <>
                <CtrlBtn onClick={() => sockRef.current?.askModerator()} label="Moderator">
                  🤖
                </CtrlBtn>
                <button onClick={() => sockRef.current?.end()} className="rounded-full bg-amber-600 px-4 py-2.5 text-sm font-semibold hover:bg-amber-500">
                  End &amp; evaluate
                </button>
              </>
            )}
            <button onClick={onExit} className="rounded-full bg-red-600 px-4 py-2.5 text-sm font-semibold hover:bg-red-500">
              Leave
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Tile({
  name,
  sub,
  color,
  speaking,
  isMod,
  muted,
}: {
  name: string;
  sub: string;
  color: string;
  speaking: boolean;
  isMod?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className="glass relative flex aspect-video flex-col items-center justify-center gap-3 rounded-2xl transition-all"
      style={{ boxShadow: speaking ? `0 0 0 2px ${color}, 0 0 30px ${color}55` : undefined }}
    >
      <div
        className="flex h-20 w-20 items-center justify-center rounded-full text-3xl font-bold text-slate-900"
        style={{ backgroundColor: color, boxShadow: speaking ? `0 0 26px ${color}` : undefined }}
      >
        {isMod ? "🤖" : name[0]?.toUpperCase()}
      </div>
      <div className="text-center">
        <div className="text-sm font-semibold">{name}</div>
        <div className="text-[11px] text-slate-400">{sub}</div>
      </div>
      {muted && <span className="absolute right-3 top-3 text-sm">🔇</span>}
      {speaking && (
        <span className="absolute left-3 top-3 flex items-center gap-0.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="eq-bar" style={{ backgroundColor: color, animationDelay: `${i * 0.12}s` }} />
          ))}
        </span>
      )}
    </div>
  );
}

function CtrlBtn({
  onClick,
  children,
  label,
  active,
  danger,
}: {
  onClick: () => void;
  children: React.ReactNode;
  label: string;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`grid h-11 w-11 place-items-center rounded-full text-lg transition ${
        danger ? "bg-red-600/80 hover:bg-red-600" : active ? "bg-white/15 hover:bg-white/25" : "glass hover:bg-white/10"
      }`}
    >
      {children}
    </button>
  );
}

function Lobby({
  code,
  isHost,
  onStart,
  onCopy,
  copied,
}: {
  code: string;
  isHost: boolean;
  onStart: () => void;
  onCopy: () => void;
  copied: boolean;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="text-4xl">👋</div>
      <div>
        <div className="font-semibold">Waiting in the lobby</div>
        <div className="mt-1 text-sm text-slate-400">Share the link, then the host starts the discussion.</div>
      </div>
      <div className="font-display text-3xl font-black tracking-[0.3em] text-gradient">{code}</div>
      <button onClick={onCopy} className="glass rounded-xl px-4 py-2 text-sm hover:text-white">
        {copied ? "Link copied!" : "📋 Copy invite link"}
      </button>
      {isHost ? (
        <button onClick={onStart} className="btn-gradient rounded-xl px-6 py-2.5 text-sm font-semibold text-white">
          Start discussion →
        </button>
      ) : (
        <div className="text-sm text-slate-500">Waiting for the host to start…</div>
      )}
    </div>
  );
}

function Results({
  evals,
  summary,
  you,
  onExit,
}: {
  evals: Evaluation[];
  summary: string;
  you: string;
  onExit: () => void;
}) {
  const ranked = [...evals].sort((a, b) => b.score - a.score);
  return (
    <div className="flex-1 overflow-y-auto p-5">
      <h2 className="font-display text-lg font-semibold">Discussion results</h2>
      {summary && <p className="mt-1 text-sm text-slate-300">{summary}</p>}
      <div className="mx-auto mt-4 max-w-xl space-y-2">
        {ranked.map((e, i) => (
          <div
            key={e.name + i}
            className={`glass rounded-2xl p-4 ${e.name === you ? "ring-1 ring-emerald-400/50" : ""}`}
          >
            <div className="flex items-center justify-between">
              <div className="font-medium">
                {i === 0 && "🏆 "}
                {e.name}
                {e.name === you && <span className="ml-2 text-xs text-emerald-400">you</span>}
              </div>
              <div className="font-display text-lg font-bold text-indigo-300">{e.score}/10</div>
            </div>
            {e.strengths && <p className="mt-1 text-xs text-emerald-300">+ {e.strengths}</p>}
            {e.improvement && <p className="text-xs text-amber-300">→ {e.improvement}</p>}
          </div>
        ))}
      </div>
      <button onClick={onExit} className="btn-gradient mx-auto mt-5 block rounded-xl px-6 py-2.5 text-sm font-semibold text-white">
        Leave room
      </button>
    </div>
  );
}
