import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { OCULUS_VISEMES } from "../lib/visemeMap";

export type AvatarMode = "idle" | "thinking" | "speaking" | "listening";

interface AvatarProps {
  url: string;
  analyserRef: MutableRefObject<AnalyserNode | null>;
  mode: AvatarMode;
  // Returns the candidate's current mic loudness (0..1) so the avatar can react
  // while listening. Optional.
  getMicLevel?: () => number;
}

const FFT_SIZE = 1024;
const GAIN = 3.5;

const EXPR: Record<
  AvatarMode,
  { smile: number; browUp: number; squint: number; browDown: number; lookUp: number }
> = {
  idle: { smile: 0.16, browUp: 0.05, squint: 0.06, browDown: 0.0, lookUp: 0.0 },
  listening: { smile: 0.2, browUp: 0.12, squint: 0.1, browDown: 0.0, lookUp: 0.0 },
  speaking: { smile: 0.14, browUp: 0.1, squint: 0.04, browDown: 0.0, lookUp: 0.0 },
  thinking: { smile: 0.03, browUp: 0.04, squint: 0.0, browDown: 0.16, lookUp: 0.5 },
};

export function Avatar({ url, analyserRef, mode, getMicLevel }: AvatarProps) {
  const { scene } = useGLTF(url);

  const morphMap = useMemo(() => {
    const map = new Map<string, { influences: number[]; index: number }[]>();
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
          if (!map.has(name)) map.set(name, []);
          map.get(name)!.push({ influences: mesh.morphTargetInfluences, index });
        }
      }
    });
    return map;
  }, [scene]);

  const setMorph = (name: string, value: number) => {
    const targets = morphMap.get(name);
    if (!targets) return;
    for (const t of targets) t.influences[t.index] = value;
  };

  const applyGaze = (gx: number, gy: number) => {
    setMorph("eyeLookOutRight", Math.max(0, gx));
    setMorph("eyeLookInLeft", Math.max(0, gx));
    setMorph("eyeLookOutLeft", Math.max(0, -gx));
    setMorph("eyeLookInRight", Math.max(0, -gx));
    setMorph("eyeLookUpLeft", Math.max(0, gy));
    setMorph("eyeLookUpRight", Math.max(0, gy));
    setMorph("eyeLookDownLeft", Math.max(0, -gy));
    setMorph("eyeLookDownRight", Math.max(0, -gy));
  };

  const head = useMemo(() => scene.getObjectByName("Head") as THREE.Object3D | null, [scene]);
  const spine = useMemo(
    () => (scene.getObjectByName("Spine1") || scene.getObjectByName("Spine")) as THREE.Object3D | null,
    [scene],
  );
  const headBase = useRef<THREE.Euler | null>(null);
  const spineBase = useRef<THREE.Euler | null>(null);
  useEffect(() => {
    if (head) headBase.current = head.rotation.clone();
    if (spine) spineBase.current = spine.rotation.clone();
  }, [head, spine]);

  // Pose arms down (static, no hands shown). World-space aim, rig-independent.
  useEffect(() => {
    const get = (n: string) => scene.getObjectByName(n) as THREE.Object3D | undefined;
    const aim = (bone?: THREE.Object3D, child?: THREE.Object3D, target?: THREE.Vector3) => {
      if (!bone || !child || !target) return;
      bone.updateWorldMatrix(true, false);
      child.updateWorldMatrix(true, false);
      const a = bone.getWorldPosition(new THREE.Vector3());
      const b = child.getWorldPosition(new THREE.Vector3());
      const cur = b.sub(a).normalize();
      const rot = new THREE.Quaternion().setFromUnitVectors(cur, target.clone().normalize());
      const boneWorld = bone.getWorldQuaternion(new THREE.Quaternion());
      const targetWorld = rot.multiply(boneWorld);
      const parentWorld = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(parentWorld.invert().multiply(targetWorld));
      bone.updateWorldMatrix(true, true);
    };
    aim(get("LeftArm"), get("LeftForeArm"), new THREE.Vector3(-0.1, -1, 0.04));
    aim(get("RightArm"), get("RightForeArm"), new THREE.Vector3(0.1, -1, 0.04));
    aim(get("LeftForeArm"), get("LeftHand"), new THREE.Vector3(-0.05, -1, 0.04));
    aim(get("RightForeArm"), get("RightHand"), new THREE.Vector3(0.05, -1, 0.04));
  }, [scene]);

  const groupRef = useRef<THREE.Group>(null);
  useEffect(() => {
    const g = groupRef.current;
    if (!g || !head) return;
    g.position.y = 0;
    g.updateWorldMatrix(true, true);
    const hp = head.getWorldPosition(new THREE.Vector3());
    g.position.y = 0.02 - hp.y;
  }, [head, scene]);

  const buffer = useRef(new Uint8Array(FFT_SIZE));
  const visemeWeights = useRef<Record<string, number>>(
    Object.fromEntries(OCULUS_VISEMES.map((v) => [v, 0])),
  );
  const blink = useRef({ next: 1.5, start: -1, again: false });
  const expr = useRef({ smile: 0.16, browUp: 0.05, squint: 0.06, browDown: 0, lookUp: 0 });
  const headPose = useRef({ x: 0, y: 0, z: 0 });
  const headTarget = useRef({ x: 0, y: 0, z: 0 });
  const nextLook = useRef(0);
  const saccade = useRef({ x: 0, y: 0, ex: 0, ey: 0, next: 0 }); // eye micro-darts
  const browFlash = useRef({ v: 0, next: 2 });

  useFrame((state, delta) => {
    const time = state.clock.elapsedTime;

    // ── Lip-sync ─────────────────────────────────────────────────────────────
    const analyser = analyserRef.current;
    let level = 0;
    if (analyser) {
      analyser.getByteTimeDomainData(buffer.current);
      let sum = 0;
      for (let i = 0; i < buffer.current.length; i++) {
        const x = (buffer.current[i] - 128) / 128;
        sum += x * x;
      }
      level = Math.min(1, Math.sqrt(sum / buffer.current.length) * GAIN);
    }
    const vTargets: Record<string, number> = {
      viseme_aa: level,
      viseme_E: level > 0.12 && level < 0.5 ? (0.5 - level) * 0.7 : 0,
    };
    const vspeed = Math.min(1, delta * 22);
    for (const v of OCULUS_VISEMES) {
      const tgt = vTargets[v] ?? 0;
      visemeWeights.current[v] += (tgt - visemeWeights.current[v]) * vspeed;
      setMorph(v, visemeWeights.current[v]);
    }

    // ── Blink (with occasional double-blink) ──────────────────────────────────
    let blinkW = 0;
    if (blink.current.start < 0 && time >= blink.current.next) blink.current.start = time;
    if (blink.current.start >= 0) {
      const dt = time - blink.current.start;
      const DUR = 0.13;
      if (dt >= DUR) {
        if (blink.current.again) {
          blink.current.again = false;
          blink.current.start = time + 0.06; // quick second blink
        } else {
          blink.current.start = -1;
          blink.current.again = Math.random() < 0.2; // sometimes double-blink next time
          blink.current.next = time + 2.0 + Math.random() * 3.5;
        }
      } else {
        blinkW = 1 - Math.abs(dt / (DUR / 2) - 1);
      }
    }
    setMorph("eyeBlinkLeft", blinkW);
    setMorph("eyeBlinkRight", blinkW);

    // ── Expression eased toward conversation state ────────────────────────────
    const t = EXPR[mode];
    const es = Math.min(1, delta * 4);
    expr.current.smile += (t.smile - expr.current.smile) * es;
    expr.current.browUp += (t.browUp - expr.current.browUp) * es;
    expr.current.squint += (t.squint - expr.current.squint) * es;
    expr.current.browDown += (t.browDown - expr.current.browDown) * es;
    expr.current.lookUp += (t.lookUp - expr.current.lookUp) * es;

    // React to the candidate's voice while listening (engaged nods + smile).
    let userLevel = 0;
    if (mode === "listening" && getMicLevel) userLevel = Math.min(1, getMicLevel() * 3);

    // Occasional subtle brow raise for liveliness.
    if (time >= browFlash.current.next) {
      browFlash.current.v = 0.18;
      browFlash.current.next = time + 3 + Math.random() * 5;
    }
    browFlash.current.v *= 1 - Math.min(1, delta * 3);

    setMorph("mouthSmileLeft", expr.current.smile + userLevel * 0.08);
    setMorph("mouthSmileRight", expr.current.smile + userLevel * 0.08);
    setMorph("browInnerUp", expr.current.browUp + level * 0.2 + browFlash.current.v);
    setMorph("browDownLeft", expr.current.browDown);
    setMorph("browDownRight", expr.current.browDown);
    setMorph("eyeSquintLeft", expr.current.squint);
    setMorph("eyeSquintRight", expr.current.squint);

    // ── Eye saccades (tiny natural darts; mostly hold eye contact) ────────────
    if (time >= saccade.current.next) {
      if (Math.random() < 0.55) {
        saccade.current.x = (Math.random() - 0.5) * 0.5;
        saccade.current.y = (Math.random() - 0.5) * 0.35;
      } else {
        saccade.current.x = 0; // return to center / eye contact
        saccade.current.y = 0;
      }
      saccade.current.next = time + 0.5 + Math.random() * 2.2;
    }
    const sspeed = Math.min(1, delta * 18);
    saccade.current.ex += (saccade.current.x - saccade.current.ex) * sspeed;
    saccade.current.ey += (saccade.current.y - saccade.current.ey) * sspeed;

    // ── Head motion + gaze ────────────────────────────────────────────────────
    if (head && headBase.current) {
      if (time >= nextLook.current) {
        const range = mode === "thinking" ? 0.5 : 0.6;
        headTarget.current = {
          x: (Math.random() - 0.5) * 0.05 * range,
          y: (Math.random() - 0.5) * 0.13 * range,
          z: (Math.random() - 0.5) * 0.04 * range,
        };
        nextLook.current = time + 2.0 + Math.random() * 2.8;
      }
      const ease = Math.min(1, delta * 2.0);
      headPose.current.x += (headTarget.current.x - headPose.current.x) * ease;
      headPose.current.y += (headTarget.current.y - headPose.current.y) * ease;
      headPose.current.z += (headTarget.current.z - headPose.current.z) * ease;

      const speakNod = Math.sin(time * 9) * level * 0.05;
      const listenNod = mode === "listening" ? (Math.sin(time * 2.4) - 0.3) * 0.03 + userLevel * 0.05 : 0;
      const thinkUp = -expr.current.lookUp * 0.12;
      const breathe = Math.sin(time * 0.8) * 0.01;

      head.rotation.x = headBase.current.x + headPose.current.x + speakNod + listenNod + breathe + thinkUp;
      head.rotation.y = headBase.current.y + headPose.current.y;
      head.rotation.z = headBase.current.z + headPose.current.z + (mode === "listening" ? 0.03 : 0);

      // Gaze: saccades + a touch of head-follow, plus look-up while thinking.
      const gx = THREE.MathUtils.clamp(saccade.current.ex + headPose.current.y * 1.2, -1, 1);
      const gy = THREE.MathUtils.clamp(saccade.current.ey + expr.current.lookUp * 0.7, -1, 1);
      applyGaze(gx, gy);
    }

    // ── Breathing (subtle chest rise) ────────────────────────────────────────
    if (spine && spineBase.current) {
      spine.rotation.x = spineBase.current.x + Math.sin(time * 0.8) * 0.012;
    }
  });

  return (
    <group ref={groupRef}>
      <primitive object={scene} />
    </group>
  );
}
