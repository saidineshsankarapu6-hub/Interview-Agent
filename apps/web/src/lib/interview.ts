export interface Turn {
  role: "you" | "agent";
  text: string;
}

import { apiUrl } from "./config";

export type Difficulty = "easy" | "medium" | "hard";

export interface InterviewContext {
  role: string;
  jd: string;
  resume: string;
  difficulty: Difficulty;
  candidateName?: string;
}

export interface AgentTurn {
  text: string;
  done: boolean; // true on the closing remark => interview is over
}

export interface Report {
  overall_score: number;
  summary: string;
  competencies: { name: string; score: number; comment: string }[];
  strengths: string[];
  improvements: string[];
  sample_answers: { question: string; suggestion: string }[];
}

// Asks the backend for the agent's next spoken turn. `questionNumber` is how
// many questions have been asked so far; the backend uses it (with difficulty)
// to decide when to wrap up.
export async function fetchNextTurn(
  ctx: InterviewContext,
  history: Turn[],
  questionNumber: number,
): Promise<AgentTurn> {
  const res = await fetch(apiUrl("/api/interview/next"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...ctx, history, question_number: questionNumber }),
  });
  if (!res.ok) {
    throw new Error(`Interview request failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as AgentTurn;
}

// Pre-warm the Groq models (fire-and-forget) so the next call isn't a cold start.
export function warm(): void {
  fetch(apiUrl("/api/warm"), { method: "POST" }).catch(() => {});
}

// Generates the scored feedback report from the full transcript.
export async function fetchReport(
  ctx: InterviewContext,
  history: Turn[],
): Promise<Report> {
  const res = await fetch(apiUrl("/api/interview/report"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...ctx, history }),
  });
  if (!res.ok) {
    throw new Error(`Report request failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as Report;
}
