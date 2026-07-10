// Group-discussion client: shared turn schedule, WebSocket streaming of one
// participant's spoken line, plus topic suggestions and scoring.
import type { MutableRefObject } from "react";
import { apiUrl, wsUrl } from "./config";
import type { Difficulty, Report } from "./interview";

// The AI panel (must match the server's roster colours/order are cosmetic only).
export const PANEL = [
  { id: "moderator", name: "David", role: "Moderator", color: "#a5b4fc" },
  { id: "maya", name: "Maya", role: "Analyst", color: "#6ee7b7" },
  { id: "arjun", name: "Arjun", role: "Visionary", color: "#fcd34d" },
  { id: "sofia", name: "Sofia", role: "Pragmatist", color: "#f9a8d4" },
] as const;

export const YOU = { id: "you", name: "You", color: "#34d399" };

export function panelMember(id: string) {
  return PANEL.find((p) => p.id === id);
}

export interface GdContext {
  topic: string;
  difficulty: Difficulty;
  candidateName: string;
}

export interface GdTranscriptTurn {
  role: string; // "agent" | "you"
  speaker: string; // display name
  speakerId: string;
  text: string;
}

export interface GdStreamDeps {
  audioCtx: AudioContext;
  analyserRef: MutableRefObject<AnalyserNode | null>;
  currentAudioRef: MutableRefObject<HTMLAudioElement | null>;
  onMeta: (speakerId: string, name: string, inviteCandidate: boolean) => void;
  onChunkText: (textSoFar: string) => void;
  registerInterrupt: (fn: (() => void) | null) => void;
}

export interface GdStreamResult {
  done: boolean;
  speakerId: string;
  name: string;
  inviteCandidate: boolean; // the moderator just called on the candidate
}

/** Streams ONE AI participant's spoken line over /ws/gd. */
export function streamGdTurn(
  ctx: GdContext,
  history: GdTranscriptTurn[],
  turnIndex: number,
  elapsedSeconds: number,
  deps: GdStreamDeps,
): Promise<GdStreamResult> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl("/ws/gd"));
    const queue: string[] = []; // base64 WAV chunks awaiting decode
    const activeSources = new Set<AudioBufferSourceNode>();
    let speakerName = "";
    let speakerId = "";
    let text = "";
    let streamEnded = false;
    let doneFlag = false;
    let settled = false;
    let opened = false;
    let bargedIn = false;
    let inviteCandidate = false;
    let decoding = false;
    let scheduledUntil = 0; // audioCtx time the last scheduled chunk ends

    const openTimer = setTimeout(() => {
      if (!opened && !settled) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        if (!settled) {
          settled = true;
          deps.registerInterrupt(null);
          reject(new Error("connection timeout"));
        }
      }
    }, 7000);

    const cleanup = () => {
      clearTimeout(openTimer);
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    };

    const settle = (r: GdStreamResult) => {
      if (settled) return;
      settled = true;
      deps.registerInterrupt(null);
      cleanup();
      resolve(r);
    };

    const maybeFinish = () => {
      if (streamEnded && queue.length === 0 && !decoding && activeSources.size === 0) {
        settle({ done: doneFlag, speakerId, name: speakerName, inviteCandidate });
      }
    };

    const b64ToBuf = (b64: string): ArrayBuffer => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    };

    // Decode each WAV chunk to an AudioBuffer and schedule it back-to-back on a
    // BufferSourceNode. Decoded buffer playback (vs an <audio> element routed
    // through the graph) doesn't stall or drop audio mid-sentence.
    const pump = async () => {
      if (decoding) return;
      decoding = true;
      try {
        while (queue.length > 0 && !bargedIn && !settled) {
          const b64 = queue.shift()!;
          let buf: AudioBuffer;
          try {
            buf = await deps.audioCtx.decodeAudioData(b64ToBuf(b64));
          } catch {
            continue; // skip an undecodable chunk rather than abort the turn
          }
          if (bargedIn || settled) break;
          await deps.audioCtx.resume().catch(() => {});
          const src = deps.audioCtx.createBufferSource();
          src.buffer = buf;
          const analyser = deps.audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          analyser.connect(deps.audioCtx.destination);
          deps.analyserRef.current = analyser;
          const startAt = Math.max(deps.audioCtx.currentTime + 0.03, scheduledUntil);
          src.start(startAt);
          scheduledUntil = startAt + buf.duration;
          activeSources.add(src);
          src.onended = () => {
            activeSources.delete(src);
            try {
              src.disconnect();
              analyser.disconnect();
            } catch {
              /* ignore */
            }
            if (activeSources.size === 0) deps.analyserRef.current = null;
            maybeFinish();
          };
        }
      } finally {
        decoding = false;
      }
      maybeFinish();
    };

    const triggerBarge = () => {
      if (settled) return;
      bargedIn = true;
      for (const s of activeSources) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          /* ignore */
        }
      }
      activeSources.clear();
      deps.analyserRef.current = null;
      queue.length = 0;
      settle({ done: doneFlag, speakerId, name: speakerName, inviteCandidate });
    };

    ws.onopen = () => {
      opened = true;
      clearTimeout(openTimer);
      ws.send(
        JSON.stringify({
          topic: ctx.topic,
          difficulty: ctx.difficulty,
          candidate_name: ctx.candidateName,
          turn_index: turnIndex,
          elapsed_seconds: elapsedSeconds,
          history: history.map((t) => ({ role: t.role, speaker: t.speaker, text: t.text })),
        }),
      );
      deps.registerInterrupt(triggerBarge);
    };

    ws.onmessage = (ev) => {
      let msg: {
        type: string;
        text?: string;
        audio?: string;
        done?: boolean;
        detail?: string;
        speaker_id?: string;
        name?: string;
        invite_candidate?: boolean;
      };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "meta") {
        speakerId = msg.speaker_id || "";
        speakerName = msg.name || "";
        inviteCandidate = !!msg.invite_candidate;
        deps.onMeta(speakerId, speakerName, inviteCandidate);
      } else if (msg.type === "chunk" && msg.audio) {
        if (msg.text) {
          text = text ? `${text} ${msg.text}` : msg.text;
          deps.onChunkText(text);
        }
        queue.push(msg.audio);
        pump();
      } else if (msg.type === "end") {
        streamEnded = true;
        doneFlag = !!msg.done;
        if (msg.speaker_id) speakerId = msg.speaker_id;
        if (typeof msg.invite_candidate === "boolean") inviteCandidate = msg.invite_candidate;
        maybeFinish();
      } else if (msg.type === "error") {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(msg.detail || "stream error"));
        }
      }
    };

    const onDrop = () => {
      if (settled) return;
      if (text) {
        streamEnded = true;
        maybeFinish();
      } else {
        settled = true;
        deps.registerInterrupt(null);
        cleanup();
        reject(new Error("connection lost"));
      }
    };
    ws.onerror = onDrop;
    ws.onclose = onDrop;
  });
}

export async function suggestTopics(role: string): Promise<string[]> {
  const res = await fetch(apiUrl("/api/gd/topics"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) throw new Error(`Topic request failed (${res.status})`);
  const data = (await res.json()) as { topics?: string[] };
  return data.topics ?? [];
}

export async function fetchGdReport(
  topic: string,
  candidateName: string,
  history: GdTranscriptTurn[],
): Promise<Report> {
  const res = await fetch(apiUrl("/api/gd/report"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      topic,
      candidate_name: candidateName,
      history: history.map((t) => ({ role: t.role, speaker: t.speaker, text: t.text })),
    }),
  });
  if (!res.ok) throw new Error(`GD report failed (${res.status}): ${await res.text()}`);
  return (await res.json()) as Report;
}
