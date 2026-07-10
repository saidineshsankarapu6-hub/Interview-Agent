// Small WebRTC mesh for room voice: every participant connects directly to every
// other (fine for small rooms). Signalling is relayed through the room WebSocket.

export interface PeerInfo {
  id: string;
  name: string;
}

// STUN finds your public address; TURN relays audio when a direct P2P path is
// blocked (symmetric NAT / strict firewalls). Set your OWN TURN (e.g. the
// self-hosted coturn on the VPS) via env — then the congested free public relay
// is dropped entirely:
//   VITE_TURN_URL        e.g. "turn:37.27.53.14:3478?transport=udp,turn:37.27.53.14:3478?transport=tcp"
//   VITE_TURN_USERNAME   e.g. "coach"
//   VITE_TURN_CREDENTIAL e.g. your coturn password
const TURN_URL = import.meta.env.VITE_TURN_URL as string | undefined;
const TURN_USERNAME = import.meta.env.VITE_TURN_USERNAME as string | undefined;
const TURN_CREDENTIAL = import.meta.env.VITE_TURN_CREDENTIAL as string | undefined;

const ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:global.stun.twilio.com:3478" },
];

if (TURN_URL) {
  // Comma-separated list supported (udp + tcp transports of the same coturn).
  ICE.push({
    urls: TURN_URL.split(",").map((u) => u.trim()).filter(Boolean),
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  });
} else {
  // Fallback: free public relay (shared/congested) until your own TURN is set.
  ICE.push(
    { urls: "turn:openrelay.metered.ca:80", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turn:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turn:openrelay.metered.ca:443?transport=tcp", username: "openrelayproject", credential: "openrelayproject" },
  );
}

// Force a clearer, loss-resilient voice codec config on the Opus payload:
// mono, in-band FEC (recovers small packet loss), no DTX gaps, and a healthy
// bitrate. Plain default Opus over a congested relay sounds thin/garbled.
function tuneAudioSdp(sdp?: string | null): string | undefined {
  if (!sdp) return sdp ?? undefined;
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
  if (!m) return sdp;
  const pt = m[1];
  const params = "minptime=10;useinbandfec=1;stereo=0;usedtx=0;maxaveragebitrate=48000;maxplaybackrate=48000";
  const fmtpRe = new RegExp(`a=fmtp:${pt} .*`);
  if (fmtpRe.test(sdp)) return sdp.replace(fmtpRe, `a=fmtp:${pt} ${params}`);
  return sdp.replace(new RegExp(`(a=rtpmap:${pt} opus/48000/2\\r?\\n)`, "i"), `$1a=fmtp:${pt} ${params}\r\n`);
}

export class MeshAudio {
  private pcs = new Map<string, RTCPeerConnection>();
  private localStream: MediaStream | null = null;
  private myId = "";

  constructor(
    private sendSignal: (to: string, data: unknown) => void,
    private onRemoteStream: (peerId: string, stream: MediaStream) => void,
    private onPeerGone: (peerId: string) => void,
  ) {}

  /** Acquire the mic. Returns false if denied/unavailable (room still works via text). */
  async start(): Promise<boolean> {
    if (this.localStream) return true;
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      return true;
    } catch {
      return false;
    }
  }

  setMyId(id: string) {
    this.myId = id;
  }

  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  setMuted(muted: boolean) {
    this.localStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
  }

  private makePc(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.localStream?.getTracks().forEach((t) => pc.addTrack(t, this.localStream!));
    pc.onicecandidate = (e) => {
      if (e.candidate) this.sendSignal(peerId, { candidate: e.candidate });
    };
    pc.ontrack = (e) => this.onRemoteStream(peerId, e.streams[0]);
    this.pcs.set(peerId, pc);
    return pc;
  }

  /** Reconcile connections with the current peer list (call on every roster change). */
  async syncPeers(peers: PeerInfo[]) {
    const ids = new Set(peers.map((p) => p.id));
    for (const [pid, pc] of [...this.pcs]) {
      if (!ids.has(pid)) {
        pc.close();
        this.pcs.delete(pid);
        this.onPeerGone(pid);
      }
    }
    for (const p of peers) {
      if (p.id === this.myId || this.pcs.has(p.id)) continue;
      // Deterministic initiator (lower id) avoids both sides offering at once.
      if (this.myId && this.myId < p.id) {
        const pc = this.makePc(p.id);
        try {
          const offer = await pc.createOffer();
          offer.sdp = tuneAudioSdp(offer.sdp);
          await pc.setLocalDescription(offer);
          this.sendSignal(p.id, { sdp: pc.localDescription });
        } catch {
          /* ignore */
        }
      }
    }
  }

  async handleSignal(from: string, data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    let pc = this.pcs.get(from);
    if (data.sdp) {
      if (!pc) pc = this.makePc(from);
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === "offer") {
        const answer = await pc.createAnswer();
        answer.sdp = tuneAudioSdp(answer.sdp);
        await pc.setLocalDescription(answer);
        this.sendSignal(from, { sdp: pc.localDescription });
      }
    } else if (data.candidate && pc) {
      try {
        await pc.addIceCandidate(data.candidate);
      } catch {
        /* ignore */
      }
    }
  }

  close() {
    for (const pc of this.pcs.values()) pc.close();
    this.pcs.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
  }
}
