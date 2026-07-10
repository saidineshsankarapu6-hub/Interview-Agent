import { useEffect, useState } from "react";
import { getSession, type SessionDetail } from "../lib/api";
import { ReportView } from "./Report";

export function HistoryDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"report" | "transcript">("report");

  useEffect(() => {
    getSession(id)
      .then(setSession)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [id]);

  return (
    <div className="aurora mx-auto flex h-full w-full max-w-2xl flex-col p-6 text-slate-100">
      <div className="mb-4 flex items-center justify-between">
        <button onClick={onBack} className="text-sm text-slate-400 hover:text-slate-200">
          ← Back to dashboard
        </button>
        {session && (
          <span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-slate-300">
            {session.kind === "group_discussion" ? "👥 Group discussion" : "🎙️ Interview"}
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}
      {!session && !error && <p className="animate-pulse text-sm text-slate-400">Loading…</p>}

      {session && (
        <>
          <h1 className="text-lg font-semibold">
            {session.kind === "group_discussion" ? session.topic : session.role || "Interview"}
          </h1>

          <div className="my-3 grid grid-cols-2 gap-1 rounded-lg bg-slate-900 p-1 text-sm">
            {(["report", "transcript"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md py-1.5 font-medium capitalize transition ${
                  tab === t ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="glass min-h-0 flex-1 overflow-hidden rounded-2xl">
            {tab === "report" ? (
              <ReportView report={session.report} onRestart={onBack} restartLabel="Back to dashboard" />
            ) : (
              <div className="h-full space-y-3 overflow-y-auto p-4 text-sm">
                {session.transcript.map((t, i) => {
                  const isYou = t.role === "you";
                  const who = t.speaker || (isYou ? "You" : "Interviewer");
                  return (
                    <div key={i}>
                      <span
                        className={`mr-2 text-xs font-semibold uppercase ${
                          isYou ? "text-emerald-400" : "text-indigo-400"
                        }`}
                      >
                        {who}
                      </span>
                      <span className="text-slate-200">{t.text}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
