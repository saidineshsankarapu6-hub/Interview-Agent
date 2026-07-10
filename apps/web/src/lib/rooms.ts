// Multiplayer group-discussion rooms: REST create/lookup + a WebSocket wrapper.
import { apiUrl, wsUrl } from "./config";
import { getToken } from "./api";

export interface RoomState {
  code: string;
  topic: string;
  status: "lobby" | "active" | "ended";
  participants: string[];
  peers: { id: string; name: string }[];
  host: string;
}

export interface RoomMessage {
  speaker: string;
  role: "participant" | "moderator";
  text: string;
}

export interface Evaluation {
  name: string;
  score: number;
  strengths: string;
  improvement: string;
}

export interface RoomInfo {
  code: string;
  topic: string;
  status: string;
  participants: number;
  exists: boolean;
}

export async function createRoom(topic: string): Promise<RoomInfo> {
  const res = await fetch(apiUrl("/api/rooms"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
    },
    body: JSON.stringify({ topic }),
  });
  if (!res.ok) {
    let detail = `${res.status}`;
    try {
      detail = (await res.json()).detail || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return (await res.json()) as RoomInfo;
}

export async function getRoom(code: string): Promise<RoomInfo> {
  const res = await fetch(apiUrl(`/api/rooms/${code}`));
  if (!res.ok) throw new Error("Room not found");
  return (await res.json()) as RoomInfo;
}

export interface RoomHandlers {
  onWelcome?: (you: { name: string; is_host: boolean; id: string }) => void;
  onState?: (s: RoomState) => void;
  onSystem?: (text: string) => void;
  onMessage?: (m: RoomMessage) => void;
  onThinking?: () => void;
  onHistory?: (t: RoomMessage[]) => void;
  onEnded?: (evals: Evaluation[], summary: string, transcript: RoomMessage[]) => void;
  onRtc?: (from: string, data: unknown) => void;
  onError?: (detail: string) => void;
  onClose?: () => void;
}

export class RoomSocket {
  private ws: WebSocket | null = null;
  constructor(
    private code: string,
    private name: string,
    private handlers: RoomHandlers,
  ) {}

  connect() {
    const ws = new WebSocket(wsUrl(`/ws/room/${this.code}`));
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join", name: this.name, token: getToken() }));
    };
    ws.onmessage = (ev) => {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      const h = this.handlers;
      switch (m.type) {
        case "welcome":
          h.onWelcome?.(m.you as { name: string; is_host: boolean; id: string });
          break;
        case "state":
          h.onState?.(m.room as RoomState);
          break;
        case "system":
          h.onSystem?.(m.text as string);
          break;
        case "message":
          h.onMessage?.({ speaker: m.speaker as string, role: m.role as RoomMessage["role"], text: m.text as string });
          break;
        case "thinking":
          h.onThinking?.();
          break;
        case "history":
          h.onHistory?.(m.transcript as RoomMessage[]);
          break;
        case "ended":
          h.onEnded?.(m.evaluations as Evaluation[], m.summary as string, m.transcript as RoomMessage[]);
          break;
        case "rtc":
          h.onRtc?.(m.from as string, m.data);
          break;
        case "error":
          h.onError?.(m.detail as string);
          break;
      }
    };
    ws.onclose = () => this.handlers.onClose?.();
    ws.onerror = () => this.handlers.onError?.("connection error");
  }

  private send(obj: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }
  contribute(text: string) {
    this.send({ type: "contribute", text });
  }
  rtc(to: string, data: unknown) {
    this.send({ type: "rtc", to, data });
  }
  start() {
    this.send({ type: "start" });
  }
  askModerator() {
    this.send({ type: "moderator" });
  }
  end() {
    this.send({ type: "end" });
  }
  close() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

// Play the moderator's line as speech locally (each client voices the AI host).
let _audio: HTMLAudioElement | null = null;
export async function playModeratorTts(text: string): Promise<void> {
  try {
    const res = await fetch(apiUrl("/api/tts"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { audioBase64: string };
    _audio?.pause();
    _audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
    await _audio.play().catch(() => {});
  } catch {
    /* ignore */
  }
}
