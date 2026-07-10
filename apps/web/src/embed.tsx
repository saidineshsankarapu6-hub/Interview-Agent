import { Suspense, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { Avatar, type AvatarMode } from "./components/Avatar";
import "./index.css";

// ─────────────────────────────────────────────────────────────────────────────
// Standalone avatar page for the Flutter WebView.
//
// Flutter drives it via these globals (call from Dart with runJavaScript):
//   window.avatarPlayChunk(base64Wav)  — enqueue + play one audio chunk (lip-syncs)
//   window.avatarStop()                — stop playback / clear the queue (interrupt)
//   window.avatarSetMode("speaking")   — idle | thinking | speaking | listening
//
// It posts messages back to Flutter on a JS channel named "FlutterAvatar":
//   "ready"             — bridge is set up
//   "playbackComplete"  — the audio queue drained (agent finished speaking)
// ─────────────────────────────────────────────────────────────────────────────

const AVATAR_URL = "/avatar.glb";

function postToFlutter(msg: string) {
  const w = window as unknown as { FlutterAvatar?: { postMessage: (m: string) => void } };
  w.FlutterAvatar?.postMessage(msg);
}

function AvatarEmbed() {
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const queueRef = useRef<string[]>([]);
  const playingRef = useRef(false);
  const turnEndingRef = useRef(false); // set by avatarEndTurn(); fires playbackComplete on drain
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const [mode, setMode] = useState<AvatarMode>("idle");

  useEffect(() => {
    const ensureCtx = () => {
      if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
      return audioCtxRef.current;
    };

    const playNext = async () => {
      if (queueRef.current.length === 0) {
        playingRef.current = false;
        analyserRef.current = null;
        // Only signal completion once the turn is explicitly ended — mid-turn
        // gaps (waiting for the next chunk) must NOT end the turn.
        if (turnEndingRef.current) {
          turnEndingRef.current = false;
          postToFlutter("playbackComplete");
        }
        return;
      }
      playingRef.current = true;
      const b64 = queueRef.current.shift()!;
      const audio = new Audio(`data:audio/wav;base64,${b64}`);
      currentAudioRef.current = audio;
      const ctx = ensureCtx();
      if (ctx.state === "suspended") await ctx.resume();
      const source = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      analyserRef.current = analyser;
      const advance = () => {
        analyserRef.current = null;
        try {
          source.disconnect();
          analyser.disconnect();
        } catch {
          /* ignore */
        }
        playingRef.current = false;
        playNext();
      };
      audio.onended = advance;
      audio.onerror = advance;
      audio.play().catch(advance);
    };

    const w = window as unknown as Record<string, unknown>;
    w.avatarPlayChunk = (b64: string) => {
      queueRef.current.push(b64);
      if (!playingRef.current) playNext();
    };
    w.avatarStop = () => {
      queueRef.current = [];
      currentAudioRef.current?.pause();
      analyserRef.current = null;
      playingRef.current = false;
      turnEndingRef.current = false;
    };
    // Flutter calls this after sending all chunks for a turn; fires
    // "playbackComplete" once the queue has drained (or immediately if idle).
    w.avatarEndTurn = () => {
      turnEndingRef.current = true;
      if (!playingRef.current && queueRef.current.length === 0) {
        turnEndingRef.current = false;
        postToFlutter("playbackComplete");
      }
    };
    w.avatarSetMode = (m: string) => setMode(m as AvatarMode);

    postToFlutter("ready");
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: [
          "radial-gradient(58% 45% at 50% 28%, rgba(255,235,205,0.16), transparent 55%)",
          "radial-gradient(125% 105% at 50% 50%, transparent 48%, rgba(0,0,0,0.55) 100%)",
          "linear-gradient(180deg, rgba(16,12,9,0.20) 0%, rgba(8,6,4,0.52) 100%)",
          "url(/office-bg.jpg) center / cover no-repeat",
        ].join(", "),
      }}
    >
      <Canvas
        camera={{ position: [0, -0.02, 1.12], fov: 24 }}
        dpr={[1, 1.5]}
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
          <Avatar url={AVATAR_URL} analyserRef={analyserRef} mode={mode} />
        </Suspense>
      </Canvas>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<AvatarEmbed />);
