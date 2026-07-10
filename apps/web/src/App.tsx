import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Avatar, type AvatarMode } from "./components/Avatar";
import { Setup } from "./components/Setup";
import { ReportView } from "./components/Report";
import { Auth } from "./components/Auth";
import { Home } from "./components/Home";
import { GroupSetup } from "./components/GroupSetup";
import { GdMeeting } from "./components/GdMeeting";
import { HistoryDetail } from "./components/HistoryDetail";
import { Subscribe } from "./components/Subscribe";
import { Admin } from "./components/Admin";
import { RoomGate } from "./components/RoomGate";
import { RoomSetup } from "./components/RoomSetup";
import {
  fetchReport,
  warm,
  type InterviewContext,
  type Report,
  type Turn,
} from "./lib/interview";
import { streamTurn } from "./lib/streamTurn";
import {
  fetchGdReport,
  panelMember,
  streamGdTurn,
  type GdContext,
  type GdStreamResult,
  type GdTranscriptTurn,
} from "./lib/gd";
import { getEntitlement, saveSession, turnsToTranscript, type Entitlement } from "./lib/api";
import { useAuth } from "./lib/auth";
import { useMic } from "./hooks/useMic";

const AVATAR_URL = "/avatar.glb";

type Screen =
  | "home"
  | "history"
  | "interview_setup"
  | "interview"
  | "group_setup"
  | "group"
  | "report"
  | "subscribe"
  | "admin"
  | "room_setup";
type AgentState = "idle" | "thinking" | "speaking";
type Mode = "interview" | "group";

export default function App() {
  const { user, loading } = useAuth();

  // --- shared audio / avatar plumbing --------------------------------------
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const interruptRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(false);
  const modeRef = useRef<Mode>("interview");

  // --- interview state ------------------------------------------------------
  const ctxRef = useRef<InterviewContext>({ role: "", jd: "", resume: "", difficulty: "medium" });
  const turnsRef = useRef<Turn[]>([]);
  const qAskedRef = useRef(0);
  const startRef = useRef(0);
  const runTurnRef = useRef<(history: Turn[]) => void>(() => {});

  // --- group-discussion state ----------------------------------------------
  const gdCtxRef = useRef<GdContext>({ topic: "", difficulty: "medium", candidateName: "" });
  const gdTurnsRef = useRef<GdTranscriptTurn[]>([]);
  const gdStartRef = useRef(0);
  const gdBusyRef = useRef(false); // one GD turn streams at a time (no overlap)
  const raisedRef = useRef(false); // candidate raised their hand to speak
  const gdContinueTimerRef = useRef<number | null>(null); // pending "next AI turn" timer
  const runGdRef = useRef<() => void>(() => {});
  const goListenRef = useRef<() => void>(() => {});

  const finishRef = useRef<() => void>(() => {});

  const [screen, setScreen] = useState<Screen>("home");
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [agentState, setAgentState] = useState<AgentState>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [gdTurns, setGdTurns] = useState<GdTranscriptTurn[]>([]);
  const [gdActive, setGdActive] = useState<string>("moderator");
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [saved, setSaved] = useState(false);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("room"),
  );

  const refreshEntitlement = useCallback(() => {
    getEntitlement()
      .then(setEntitlement)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) refreshEntitlement();
  }, [user, refreshEntitlement]);

  // Press Space to interrupt the current speaker.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && interruptRef.current) {
        e.preventDefault();
        interruptRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keep models warm during a live session.
  useEffect(() => {
    if (screen !== "interview" && screen !== "group") return;
    const id = setInterval(() => warm(), 8000);
    return () => clearInterval(id);
  }, [screen]);

  // --- transcript -> heard dispatcher --------------------------------------
  const handleHeard = useCallback((heard: string) => {
    if (!activeRef.current) return;
    turnsRef.current = [...turnsRef.current, { role: "you", text: heard }];
    setTurns(turnsRef.current);
    runTurnRef.current(turnsRef.current);
  }, []);

  // In GD the result comes back via a one-shot callback (so the loop can move on
  // when you stay silent), so the hook's global callback only feeds the interview.
  const mic = useMic(handleHeard);
  const micStatusRef = useRef(mic.status);
  micStatusRef.current = mic.status;

  // GD: called once after the candidate's mic turn (text is "" if they stayed quiet).
  const handleGdResult = useCallback((text: string) => {
    if (!activeRef.current) return;
    if (text) {
      gdTurnsRef.current = [
        ...gdTurnsRef.current,
        { role: "you", speaker: "You", speakerId: "you", text },
      ];
      setGdTurns(gdTurnsRef.current);
    }
    setGdActive("moderator");
    runGdRef.current(); // continue the discussion whether or not you spoke
  }, []);

  // GD: open the mic for the candidate (called on invite or when they raise a hand).
  const goListen = useCallback(() => {
    if (!activeRef.current) return;
    raisedRef.current = false;
    // Cancel any pending "next AI turn" so it can't talk over you.
    if (gdContinueTimerRef.current) {
      clearTimeout(gdContinueTimerRef.current);
      gdContinueTimerRef.current = null;
    }
    setGdActive("you");
    setAgentState("idle");
    if (micStatusRef.current === "listening") return;
    mic.listen(handleGdResult);
  }, [mic, handleGdResult]);
  goListenRef.current = goListen;

  // --- save completed session ----------------------------------------------
  const persist = useCallback(async (rep: Report) => {
    try {
      if (modeRef.current === "group") {
        await saveSession({
          kind: "group_discussion",
          topic: gdCtxRef.current.topic,
          difficulty: gdCtxRef.current.difficulty,
          transcript: gdTurnsRef.current.map((t) => ({ role: t.role, speaker: t.speaker, text: t.text })),
          report: rep,
          elapsed_seconds: (Date.now() - gdStartRef.current) / 1000,
        });
      } else {
        await saveSession({
          kind: "interview",
          role: ctxRef.current.role,
          difficulty: ctxRef.current.difficulty,
          jd: ctxRef.current.jd,
          resume: ctxRef.current.resume,
          transcript: turnsToTranscript(turnsRef.current),
          report: rep,
          elapsed_seconds: (Date.now() - startRef.current) / 1000,
        });
      }
      setSaved(true);
    } catch {
      /* non-fatal: the report is still shown */
    }
  }, []);

  // --- interview loop -------------------------------------------------------
  const runAgentTurn = useCallback(
    async (history: Turn[]) => {
      if (!activeRef.current) return;
      setError(null);
      setAgentState("thinking");
      try {
        let agentIdx = -1;
        const elapsedSeconds = (Date.now() - startRef.current) / 1000;
        const deps = {
          audioCtx: audioCtxRef.current!,
          analyserRef,
          currentAudioRef,
          watch: mic.watch,
          registerInterrupt: (fn: (() => void) | null) => {
            interruptRef.current = fn;
          },
          onChunkText: (textSoFar: string) => {
            if (agentIdx < 0) {
              turnsRef.current = [...turnsRef.current, { role: "agent", text: textSoFar }];
              agentIdx = turnsRef.current.length - 1;
              setAgentState("speaking");
            } else {
              turnsRef.current = turnsRef.current.map((t, i) =>
                i === agentIdx ? { role: "agent", text: textSoFar } : t,
              );
            }
            setTurns(turnsRef.current);
          },
        };
        let res: { done: boolean; bargedIn: boolean } | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            res = await streamTurn(ctxRef.current, history, qAskedRef.current, elapsedSeconds, deps);
            break;
          } catch (err) {
            if (!activeRef.current) return;
            if (agentIdx >= 0 || attempt === 2) throw err;
          }
        }
        if (!res || !activeRef.current) return;
        if (res.done) {
          finishRef.current();
          return;
        }
        qAskedRef.current += 1;
        setAgentState("idle");
        if (activeRef.current) {
          setTimeout(() => {
            if (activeRef.current) mic.listen();
          }, 350);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setAgentState("idle");
      }
    },
    [mic],
  );
  runTurnRef.current = runAgentTurn;

  // --- group-discussion loop (natural free-flow) ---------------------------
  // The server's director decides who speaks next; we stream each AI turn,
  // auto-open the mic when the moderator invites you, and let you raise a hand
  // to jump in at any time.
  const runGdTurn = useCallback(async () => {
    if (!activeRef.current) return;
    if (raisedRef.current) {
      goListenRef.current(); // you want to speak between turns
      return;
    }
    if (gdBusyRef.current) return; // one AI turn at a time (no overlap)
    gdBusyRef.current = true;

    setError(null);
    setAgentState("thinking");
    let curWho = "moderator";
    let curName = "";
    let agentIdx = -1;
    let res: GdStreamResult | null = null;
    try {
      const elapsed = (Date.now() - gdStartRef.current) / 1000;
      const turnIndex = gdTurnsRef.current.length;
      const deps = {
        audioCtx: audioCtxRef.current!,
        analyserRef,
        currentAudioRef,
        onMeta: (sid: string, name: string) => {
          curWho = sid;
          curName = name;
          setGdActive(sid);
        },
        onChunkText: (textSoFar: string) => {
          if (agentIdx < 0) {
            gdTurnsRef.current = [
              ...gdTurnsRef.current,
              { role: "agent", speaker: curName, speakerId: curWho, text: textSoFar },
            ];
            agentIdx = gdTurnsRef.current.length - 1;
            setAgentState("speaking");
          } else {
            gdTurnsRef.current = gdTurnsRef.current.map((t, i) =>
              i === agentIdx ? { ...t, speaker: curName, speakerId: curWho, text: textSoFar } : t,
            );
          }
          setGdTurns(gdTurnsRef.current);
        },
        registerInterrupt: (fn: (() => void) | null) => {
          interruptRef.current = fn;
        },
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          res = await streamGdTurn(gdCtxRef.current, gdTurnsRef.current, turnIndex, elapsed, deps);
          break;
        } catch (err) {
          if (!activeRef.current) return;
          if (agentIdx >= 0 || attempt === 2) throw err;
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAgentState("idle");
      return;
    } finally {
      gdBusyRef.current = false;
    }
    if (!res || !activeRef.current) return;
    if (res.done) {
      finishRef.current();
      return;
    }
    // Moderator called on you, or you raised a hand mid-turn -> your turn now.
    if (raisedRef.current || res.inviteCandidate) {
      goListenRef.current();
      return;
    }
    setAgentState("idle");
    gdContinueTimerRef.current = window.setTimeout(() => {
      gdContinueTimerRef.current = null;
      if (activeRef.current) runGdRef.current();
    }, 600);
  }, []);
  runGdRef.current = runGdTurn;

  // Raise a hand to jump into the discussion at any moment.
  const raiseHand = useCallback(() => {
    if (!activeRef.current || micStatusRef.current !== "idle") return;
    if (gdBusyRef.current) {
      raisedRef.current = true;
      interruptRef.current?.(); // cut the current speaker; the loop then opens your mic
    } else {
      goListenRef.current();
    }
  }, []);

  // --- start / finish -------------------------------------------------------
  const armAudio = useCallback(async () => {
    const actx = audioCtxRef.current ?? new AudioContext();
    audioCtxRef.current = actx;
    try {
      await actx.resume();
      await mic.arm();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [mic]);

  const startInterview = useCallback(
    async (ctx: InterviewContext) => {
      warm();
      modeRef.current = "interview";
      await armAudio();
      ctxRef.current = { ...ctx, candidateName: user?.name || "" };
      turnsRef.current = [];
      qAskedRef.current = 0;
      startRef.current = Date.now();
      setTurns([]);
      setReport(null);
      setSaved(false);
      activeRef.current = true;
      setScreen("interview");
      runAgentTurn([]);
    },
    [armAudio, runAgentTurn, user],
  );

  const startGroup = useCallback(
    async (ctx: GdContext) => {
      warm();
      modeRef.current = "group";
      await armAudio();
      gdCtxRef.current = { ...ctx, candidateName: user?.name || "" };
      gdTurnsRef.current = [];
      gdBusyRef.current = false;
      raisedRef.current = false;
      gdStartRef.current = Date.now();
      setGdTurns([]);
      setGdActive("moderator");
      setReport(null);
      setSaved(false);
      activeRef.current = true;
      setScreen("group");
      runGdTurn();
    },
    [armAudio, runGdTurn, user],
  );

  const finishSession = useCallback(async () => {
    activeRef.current = false;
    currentAudioRef.current?.pause();
    analyserRef.current = null;
    mic.stopListen();
    setAgentState("idle");
    setScreen("report");
    setReport(null);
    setError(null);
    setSaved(false);
    try {
      const r =
        modeRef.current === "group"
          ? await fetchGdReport(gdCtxRef.current.topic, gdCtxRef.current.candidateName, gdTurnsRef.current)
          : await fetchReport(ctxRef.current, turnsRef.current);
      setReport(r);
      persist(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [mic, persist]);
  finishRef.current = finishSession;

  const goHome = useCallback(() => {
    activeRef.current = false;
    mic.release();
    currentAudioRef.current?.pause();
    analyserRef.current = null;
    setReport(null);
    setTurns([]);
    setGdTurns([]);
    turnsRef.current = [];
    gdTurnsRef.current = [];
    setError(null);
    refreshEntitlement(); // a completed session may have spent a credit
    setScreen("home");
  }, [mic, refreshEntitlement]);

  // --- derived UI -----------------------------------------------------------
  const avatarMode: AvatarMode =
    agentState === "thinking"
      ? "thinking"
      : agentState === "speaking"
        ? "speaking"
        : mic.status === "listening"
          ? "listening"
          : "idle";
  const statusLabel =
    agentState === "thinking"
      ? "Thinking…"
      : agentState === "speaking"
        ? screen === "group"
          ? "Speaking… tap ✋ to jump in"
          : "Speaking… press Space to interrupt"
        : mic.status === "listening"
          ? "Listening… speak now, pause when done"
          : mic.status === "transcribing"
            ? "Transcribing…"
            : screen === "group"
              ? "Tap ✋ to jump in and speak"
              : "—";

  // === render ===============================================================
  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0b0f1a] text-slate-400">
        <p className="animate-pulse text-sm">Loading…</p>
      </div>
    );
  }
  // A shared room link works for anyone (even signed-out guests).
  if (roomCode) {
    return (
      <RoomGate
        code={roomCode}
        defaultName={user?.name ?? ""}
        onExit={() => {
          setRoomCode(null);
          window.history.replaceState({}, "", window.location.pathname);
          refreshEntitlement();
        }}
      />
    );
  }
  if (!user) return <Auth />;

  const startGated = (target: Screen) => {
    if (entitlement && !entitlement.can_start) setScreen("subscribe");
    else setScreen(target);
  };

  // Full-screen (no avatar) screens.
  if (screen === "home") {
    return (
      <Home
        entitlement={entitlement}
        onStartInterview={() => startGated("interview_setup")}
        onStartGroup={() => startGated("group_setup")}
        onStartRoom={() => startGated("room_setup")}
        onUpgrade={() => setScreen("subscribe")}
        onOpenAdmin={() => setScreen("admin")}
        onOpenSession={(id) => {
          setHistoryId(id);
          setScreen("history");
        }}
      />
    );
  }
  if (screen === "history" && historyId != null) {
    return <HistoryDetail id={historyId} onBack={() => setScreen("home")} />;
  }
  if (screen === "room_setup") {
    return (
      <RoomSetup
        onCreated={(c) => setRoomCode(c)}
        onJoin={(c) => setRoomCode(c)}
        onBack={() => setScreen("home")}
      />
    );
  }
  if (screen === "subscribe") {
    return (
      <Subscribe
        onBack={() => {
          refreshEntitlement();
          setScreen("home");
        }}
        onActivated={refreshEntitlement}
      />
    );
  }
  if (screen === "admin") {
    return <Admin onBack={() => setScreen("home")} />;
  }

  const isGroup = screen === "group" || screen === "group_setup" || (screen === "report" && modeRef.current === "group");

  return (
    <div className="flex h-full w-full text-slate-100">
      {/* Stage: 3D avatar for interview/report, a meeting grid for group */}
      <div
        className="relative flex-1"
        style={
          screen === "group"
            ? {
                background: [
                  "radial-gradient(70% 60% at 50% 30%, rgba(99,102,241,0.12), transparent 60%)",
                  "linear-gradient(180deg, #0c1120 0%, #070a12 100%)",
                ].join(", "),
              }
            : {
                background: [
                  "radial-gradient(58% 45% at 50% 28%, rgba(255,235,205,0.16), transparent 55%)",
                  "radial-gradient(125% 105% at 50% 50%, transparent 48%, rgba(0,0,0,0.55) 100%)",
                  "linear-gradient(180deg, rgba(16,12,9,0.20) 0%, rgba(8,6,4,0.52) 100%)",
                  "url(/office-bg.jpg) center / cover no-repeat",
                ].join(", "),
              }
        }
      >
        {screen === "group" ? (
          <GdMeeting
            activeId={gdActive}
            speaking={
              agentState === "speaking" || (gdActive === "you" && mic.status === "listening")
            }
          />
        ) : (
          <Canvas
            camera={{ position: [0, -0.02, 1.12], fov: 24 }}
            dpr={[1, 1.5]}
            performance={{ min: 0.5 }}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            onCreated={({ gl, camera }) => {
              gl.toneMappingExposure = 1.05;
              camera.lookAt(0, -0.02, 0);
            }}
          >
            <Environment resolution={256}>
              <Lightformer intensity={2.2} position={[0, 3, 2]} scale={[6, 3, 1]} color="#fff3e6" />
              <Lightformer intensity={1.1} position={[3, 1, 2]} scale={3} color="#ffe6d0" />
              <Lightformer intensity={0.9} position={[-3, 1, 1]} scale={3} color="#cfe0ff" />
            </Environment>
            <ambientLight intensity={0.25} />
            <directionalLight position={[2, 3, 2]} intensity={1.5} color="#fff6ec" />
            <directionalLight position={[-2, 1, 1]} intensity={0.5} color="#cfe0ff" />
            <Suspense fallback={null}>
              <Avatar url={AVATAR_URL} analyserRef={analyserRef} mode={avatarMode} getMicLevel={mic.getMicLevel} />
            </Suspense>
          </Canvas>
        )}

        {(screen === "interview" || screen === "group") && (
          <div className="pointer-events-none absolute left-1/2 top-5 -translate-x-1/2 rounded-full bg-slate-900/70 px-4 py-1.5 text-sm font-medium text-slate-200 backdrop-blur">
            {statusLabel}
          </div>
        )}
      </div>

      {/* Right panel */}
      <div className="flex w-[26rem] flex-col border-l border-slate-800 bg-slate-900/70 backdrop-blur">
        {screen === "interview_setup" && (
          <>
            <PanelHeader title="Mock interview" onBack={goHome} />
            <div className="flex min-h-0 flex-1 flex-col">
              <Setup onStart={startInterview} />
            </div>
          </>
        )}

        {screen === "group_setup" && (
          <GroupSetup candidateName={user.name || ""} onStart={startGroup} onBack={goHome} />
        )}

        {screen === "interview" && (
          <LiveTranscript
            title="Interview"
            subtitle={ctxRef.current.role}
            agentState={agentState}
            onEnd={finishSession}
            onInterrupt={() => interruptRef.current?.()}
            onAnswer={() => mic.listen()}
            micStatus={mic.status}
            error={error || mic.error}
          >
            {turns.length === 0 ? (
              <p className="text-xs text-slate-600">The interview will appear here…</p>
            ) : (
              turns.map((t, i) => (
                <div key={i}>
                  <span
                    className={`mr-2 text-xs font-semibold uppercase ${
                      t.role === "agent" ? "text-indigo-400" : "text-emerald-400"
                    }`}
                  >
                    {t.role === "agent" ? "Interviewer" : "You"}
                  </span>
                  <span className="text-slate-200">{t.text}</span>
                </div>
              ))
            )}
          </LiveTranscript>
        )}

        {screen === "group" && (
          <LiveTranscript
            title="Group discussion"
            subtitle={gdCtxRef.current.topic}
            agentState={agentState}
            onEnd={finishSession}
            onInterrupt={() => interruptRef.current?.()}
            onRaiseHand={raiseHand}
            micStatus={mic.status}
            error={error || mic.error}
          >
            {gdTurns.length === 0 ? (
              <p className="text-xs text-slate-600">The discussion will appear here…</p>
            ) : (
              gdTurns.map((t, i) => {
                const member = panelMember(t.speakerId);
                const color = t.role === "you" ? "#34d399" : member?.color ?? "#a5b4fc";
                return (
                  <div key={i}>
                    <span
                      className="mr-2 text-xs font-semibold uppercase"
                      style={{ color }}
                    >
                      {t.speaker || (t.role === "you" ? "You" : "Panel")}
                    </span>
                    <span className="text-slate-200">{t.text}</span>
                  </div>
                );
              })
            )}
          </LiveTranscript>
        )}

        {screen === "report" &&
          (report ? (
            <div className="flex h-full flex-col">
              {saved && (
                <div className="px-5 pt-3 text-xs text-emerald-400">✓ Saved to your history</div>
              )}
              <ReportView report={report} onRestart={goHome} restartLabel="Back to dashboard" />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-5">
              {error ? (
                <>
                  <p className="text-sm text-red-300">{error}</p>
                  <button
                    onClick={goHome}
                    className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium hover:bg-indigo-500"
                  >
                    Back to dashboard
                  </button>
                </>
              ) : (
                <p className="animate-pulse text-sm text-slate-400">
                  {isGroup ? "Scoring your discussion…" : "Scoring your interview…"}
                </p>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}

function PanelHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-slate-800 p-4">
      <button onClick={onBack} className="text-sm text-slate-400 hover:text-slate-200">
        ←
      </button>
      <h1 className="text-sm font-semibold">{title}</h1>
    </div>
  );
}

function LiveTranscript({
  title,
  subtitle,
  agentState,
  micStatus,
  error,
  onEnd,
  onInterrupt,
  onAnswer,
  onRaiseHand,
  children,
}: {
  title: string;
  subtitle: string;
  agentState: AgentState;
  micStatus: string;
  error: string | null;
  onEnd: () => void;
  onInterrupt: () => void;
  onAnswer?: () => void; // interview: tap to answer
  onRaiseHand?: () => void; // group discussion: jump in any time
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full flex-col p-5">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-lg font-semibold">{title}</h1>
        <button
          onClick={onEnd}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-500"
        >
          End &amp; get feedback
        </button>
      </div>
      <div className="mb-2 line-clamp-2 text-xs text-slate-500">{subtitle}</div>

      <div className="flex-1 space-y-3 overflow-y-auto rounded-md border border-slate-800 bg-slate-950/60 p-3 text-sm">
        {children}
      </div>

      {/* Group discussion: a persistent "raise hand" so you can speak any time. */}
      {onRaiseHand ? (
        micStatus === "listening" ? (
          <div className="mt-3 rounded-md border border-emerald-700/50 bg-emerald-950/30 px-4 py-2 text-center text-sm text-emerald-300">
            🎙️ Listening — speak now, pause when done
          </div>
        ) : micStatus === "transcribing" ? (
          <div className="mt-3 px-4 py-2 text-center text-sm text-slate-400">Transcribing…</div>
        ) : (
          <button
            onClick={onRaiseHand}
            className="mt-3 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium hover:bg-emerald-500"
          >
            ✋ Jump in to speak
          </button>
        )
      ) : (
        <>
          {agentState === "speaking" && (
            <button
              onClick={onInterrupt}
              className="mt-3 rounded-md bg-amber-600 px-4 py-2 text-sm font-medium hover:bg-amber-500"
            >
              ✋ Interrupt (or press Space)
            </button>
          )}
          {agentState === "idle" && micStatus === "idle" && onAnswer && (
            <button
              onClick={onAnswer}
              className="mt-3 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium hover:bg-emerald-500"
            >
              🎤 Answer
            </button>
          )}
        </>
      )}

      {error && (
        <div className="mt-3 rounded-md border border-red-800 bg-red-950/50 p-3 text-xs text-red-300">
          {error}
        </div>
      )}
    </div>
  );
}
