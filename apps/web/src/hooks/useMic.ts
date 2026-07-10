import { useCallback, useRef, useState } from "react";
import { apiUrl } from "../lib/config";

export type MicStatus = "idle" | "listening" | "transcribing";

// Voice-activity detection tunables.
const SILENCE_MS = 1700; // pause this long after speech => answer is done (don't cut people off)
const BASE_RMS = 0.018; // floor speech threshold (kept low so normal/quiet voices register)
const MIN_SPEECH_MS = 300; // need at least this much detected speech to accept
const TRANSCRIBE_MS = 1200; // ...OR this much recorded audio -> transcribe anyway (VAD-miss safety net)
const MAX_LISTEN_MS = 25000; // stop listening if no real answer arrives
const FFT = 1024;
const MIN_BLOB_BYTES = 1200;

function pickMime(): { mime: string; ext: string } {
  if (typeof MediaRecorder !== "undefined") {
    if (MediaRecorder.isTypeSupported("audio/webm")) return { mime: "audio/webm", ext: "webm" };
    if (MediaRecorder.isTypeSupported("audio/mp4")) return { mime: "audio/mp4", ext: "mp4" };
  }
  return { mime: "", ext: "webm" };
}

/**
 * A persistent mic session for the interview:
 *  - arm():    open the mic once (prompts permission), keep it open.
 *  - listen(): record one answer, auto-stop on silence, transcribe -> onTranscript.
 *  - watch():  fire a callback when sustained speech is detected (barge-in).
 *  - release(): tear everything down at the end of the interview.
 */
export function useMic(onTranscript: (text: string) => void) {
  const [status, setStatus] = useState<MicStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const cbRef = useRef(onTranscript);
  cbRef.current = onTranscript;

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const bufRef = useRef(new Uint8Array(FFT));
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const listenRafRef = useRef<number | null>(null);
  const watchRafRef = useRef<number | null>(null);
  const speechMsRef = useRef(0); // accumulated real-speech time in the current listen
  const mimeRef = useRef("");
  const extRef = useRef("webm");

  const arm = useCallback(async () => {
    if (streamRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Microphone unavailable: the browser only allows it on a secure page. " +
          "Open this site over HTTPS (or on http://localhost).",
      );
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = stream;
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT;
    ctx.createMediaStreamSource(stream).connect(analyser);
    analyserRef.current = analyser;
    try {
      await ctx.resume(); // ensure the analyser actually receives samples
    } catch {
      /* ignore */
    }
    const { mime, ext } = pickMime();
    mimeRef.current = mime;
    extRef.current = ext;
  }, []);

  // Current mic loudness (RMS, ~0..1).
  const readLevel = useCallback(() => {
    const a = analyserRef.current;
    if (!a) return 0;
    a.getByteTimeDomainData(bufRef.current);
    let sum = 0;
    for (let i = 0; i < bufRef.current.length; i++) {
      const x = (bufRef.current[i] - 128) / 128;
      sum += x * x;
    }
    return Math.sqrt(sum / bufRef.current.length);
  }, []);

  // Fire onDetect when the candidate speaks (barge-in). Uses an adaptive floor:
  // it tracks the ambient/residual-echo level when quiet, and triggers on speech
  // clearly above it. Echo cancellation keeps the agent's own voice below the floor.
  const watch = useCallback(
    (onDetect: () => void, sustainMs = 300) => {
      let loudStart = 0;
      let ambient = 0.012;
      const tick = () => {
        const lvl = readLevel();
        const now = performance.now();
        // High threshold + longer sustain so the agent's own echo / room noise
        // doesn't falsely interrupt it; only a deliberate, sustained voice does.
        const threshold = Math.max(0.07, ambient * 3);
        if (lvl > threshold) {
          if (loudStart === 0) loudStart = now;
          else if (now - loudStart > sustainMs) {
            if (watchRafRef.current) cancelAnimationFrame(watchRafRef.current);
            watchRafRef.current = null;
            onDetect();
            return;
          }
        } else {
          loudStart = 0;
          ambient += (lvl - ambient) * 0.04; // track the quiet floor
        }
        watchRafRef.current = requestAnimationFrame(tick);
      };
      watchRafRef.current = requestAnimationFrame(tick);
      return () => {
        if (watchRafRef.current) cancelAnimationFrame(watchRafRef.current);
        watchRafRef.current = null;
      };
    },
    [readLevel],
  );

  const stopListen = useCallback(() => {
    if (listenRafRef.current) cancelAnimationFrame(listenRafRef.current);
    listenRafRef.current = null;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
  }, []);

  // listen records one answer. Pass `onResult` for a one-shot result (called
  // with the transcript, or "" if nothing was heard) — used by group discussion
  // so it can move on when you stay silent. Without it, transcripts go to the
  // hook's global onTranscript (the interview path).
  const listen = useCallback(
    async (onResult?: (text: string) => void, opts?: { requireSpeech?: boolean }) => {
      const requireSpeech = opts?.requireSpeech ?? false;
      try {
        await arm();
        const stream = streamRef.current!;
        const rec = new MediaRecorder(
          stream,
          mimeRef.current ? { mimeType: mimeRef.current } : undefined,
        );
        recorderRef.current = rec;
        chunksRef.current = [];
        const startedAt = performance.now();
        const deliver = (text: string) => {
          if (onResult) onResult(text);
          else if (text) cbRef.current(text);
        };
        rec.ondataavailable = (e) => {
          if (e.data.size) chunksRef.current.push(e.data);
        };
        rec.onstop = async () => {
          const blob = new Blob(chunksRef.current, { type: mimeRef.current || "audio/webm" });
          const recordedMs = performance.now() - startedAt;
          // Transcribe if we detected real speech OR (unless requireSpeech) the
          // clip is long enough that the user clearly said something the VAD
          // under-counted. In push-to-talk rooms we set requireSpeech so a tap
          // with no real speech is dropped instead of fed to Whisper (which
          // otherwise hallucinates / loops on the silence + room echo).
          const worthSending =
            blob.size >= MIN_BLOB_BYTES &&
            (speechMsRef.current >= MIN_SPEECH_MS || (!requireSpeech && recordedMs >= TRANSCRIBE_MS));
          if (!worthSending) {
            setStatus("idle");
            deliver("");
            return;
          }
          setStatus("transcribing");
          try {
            const fd = new FormData();
            fd.append("file", blob, `answer.${extRef.current}`);
            const res = await fetch(apiUrl("/api/stt"), { method: "POST", body: fd });
            if (!res.ok) throw new Error(`STT failed (${res.status}): ${await res.text()}`);
            const data = (await res.json()) as { text: string };
            setStatus("idle");
            deliver(data.text || "");
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            setStatus("idle");
            deliver("");
          }
        };
        rec.start(100);
        setStatus("listening");

        speechMsRef.current = 0;
        let silenceStart = 0;
        let ambient = 0.01; // adaptive quiet-floor estimate
        let lastT = performance.now();
        const tick = () => {
          const v = readLevel();
          const now = performance.now();
          const dt = now - lastT;
          lastT = now;
          // Threshold adapts to the room: a bit above the tracked quiet floor,
          // but never below BASE_RMS, so normal speech always registers.
          const threshold = Math.max(BASE_RMS, ambient * 2.2 + 0.006);
          if (v > threshold) {
            speechMsRef.current += dt;
            silenceStart = 0;
          } else {
            ambient += (v - ambient) * 0.05; // track the quiet floor while idle
            if (speechMsRef.current > 0) {
              if (silenceStart === 0) silenceStart = now;
              else if (now - silenceStart > SILENCE_MS) {
                stopListen();
                return;
              }
            }
          }
          if (now - startedAt > MAX_LISTEN_MS) {
            stopListen();
            return;
          }
          listenRafRef.current = requestAnimationFrame(tick);
        };
        listenRafRef.current = requestAnimationFrame(tick);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("idle");
        onResult?.("");
      }
    },
    [arm, readLevel, stopListen],
  );

  const release = useCallback(() => {
    if (listenRafRef.current) cancelAnimationFrame(listenRafRef.current);
    if (watchRafRef.current) cancelAnimationFrame(watchRafRef.current);
    listenRafRef.current = null;
    watchRafRef.current = null;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    analyserRef.current = null;
    setStatus("idle");
  }, []);

  return { status, error, arm, listen, watch, stopListen, release, getMicLevel: readLevel };
}
