import type { MutableRefObject } from "react";
import { wsUrl } from "./config";
import type { InterviewContext, Turn } from "./interview";

export interface StreamTurnDeps {
  audioCtx: AudioContext;
  analyserRef: MutableRefObject<AnalyserNode | null>;
  currentAudioRef: MutableRefObject<HTMLAudioElement | null>;
  // Start watching the mic for barge-in; returns a cancel fn.
  watch: (onDetect: () => void) => () => void;
  // Called as sentences arrive, with the agent text accumulated so far (live caption).
  onChunkText: (textSoFar: string) => void;
  // Registers a manual-interrupt fn (button/key) for this turn; null when the turn ends.
  registerInterrupt: (fn: (() => void) | null) => void;
}

export interface StreamTurnResult {
  done: boolean; // interview is over (closing remark)
  bargedIn: boolean; // candidate interrupted
}

/**
 * Streams one agent turn over a WebSocket: text arrives immediately, then audio
 * sentence-by-sentence. Audio chunks are played back-to-back with lip-sync, and
 * the candidate can barge in to interrupt.
 */
export function streamTurn(
  ctx: InterviewContext,
  history: Turn[],
  questionNumber: number,
  elapsedSeconds: number,
  deps: StreamTurnDeps,
): Promise<StreamTurnResult> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl("/ws/interview"));
    const queue: string[] = []; // base64 wav chunks waiting to play
    let agentText = "";
    let streamEnded = false;
    let doneFlag = false;
    let playing = false;
    let bargedIn = false;
    let settled = false;
    let opened = false;
    let cancelWatch: (() => void) | null = null;

    // Fail a hung handshake fast (occasionally a tunnel connection stalls) so the
    // caller can retry instead of the whole turn freezing.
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
      cancelWatch?.();
      cancelWatch = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    };

    const settle = (result: StreamTurnResult) => {
      if (settled) return;
      settled = true;
      deps.registerInterrupt(null);
      cleanup();
      resolve(result);
    };

    const maybeFinish = () => {
      if (streamEnded && queue.length === 0 && !playing) {
        settle({ done: doneFlag, bargedIn: false });
      }
    };

    const playNext = () => {
      if (bargedIn || settled) return;
      if (queue.length === 0) {
        maybeFinish();
        return;
      }
      playing = true;
      const b64 = queue.shift()!;
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      deps.currentAudioRef.current = audio;
      const source = deps.audioCtx.createMediaElementSource(audio);
      const analyser = deps.audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      analyser.connect(deps.audioCtx.destination);
      deps.analyserRef.current = analyser;
      const advance = () => {
        deps.analyserRef.current = null;
        source.disconnect();
        analyser.disconnect();
        playing = false;
        playNext();
      };
      audio.onended = advance;
      audio.onerror = advance;
      audio.play().catch(advance);
    };

    const triggerBarge = () => {
      if (settled) return;
      bargedIn = true;
      deps.currentAudioRef.current?.pause();
      deps.analyserRef.current = null;
      queue.length = 0;
      settle({ done: false, bargedIn: true });
    };

    ws.onopen = () => {
      opened = true;
      clearTimeout(openTimer);
      ws.send(
        JSON.stringify({
          ...ctx,
          candidate_name: ctx.candidateName ?? "",
          history,
          question_number: questionNumber,
          elapsed_seconds: elapsedSeconds,
        }),
      );
      // Voice barge-in is OFF by default: on speakers the agent's own voice (and
      // room noise) was crossing the mic threshold and cutting it off mid-sentence
      // ("stops in the middle"). Manual interrupt (Space / button) stays — it never
      // false-triggers. (To re-enable voice barge, restore: deps.watch(triggerBarge).)
      deps.registerInterrupt(triggerBarge); // manual interrupt (button / key)
    };

    ws.onmessage = (ev) => {
      let msg: { type: string; text?: string; audio?: string; done?: boolean; detail?: string };
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "chunk" && msg.audio) {
        if (msg.text) {
          agentText = agentText ? `${agentText} ${msg.text}` : msg.text;
          deps.onChunkText(agentText);
        }
        queue.push(msg.audio);
        if (!playing) playNext();
      } else if (msg.type === "end") {
        streamEnded = true;
        doneFlag = !!msg.done;
        maybeFinish();
      } else if (msg.type === "error") {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(msg.detail || "stream error"));
        }
      }
    };

    // If the socket errors or closes before the "end" message, don't hang the
    // loop. If we already got some of the agent's turn, finish gracefully (play
    // out what we have, then continue). If we got nothing, surface an error.
    const onDrop = () => {
      if (settled) return;
      if (agentText) {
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
