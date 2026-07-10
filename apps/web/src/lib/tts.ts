import { apiUrl } from "./config";

export interface TtsResponse {
  audioBase64: string;
  mime: string;
}

// Calls the FastAPI backend, which proxies Groq PlayAI TTS and returns the
// synthesized audio. Lip-sync is derived from the audio amplitude on the client.
export async function fetchTts(text: string): Promise<TtsResponse> {
  const res = await fetch(apiUrl("/api/tts"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    throw new Error(`TTS request failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as TtsResponse;
}
