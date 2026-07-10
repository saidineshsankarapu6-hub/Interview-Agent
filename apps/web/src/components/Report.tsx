import type { Report } from "../lib/interview";

function ScoreBar({ score, max }: { score: number; max: number }) {
  const pct = Math.round((score / max) * 100);
  const color = pct >= 70 ? "bg-emerald-500" : pct >= 45 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-800">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function ReportView({
  report,
  onRestart,
  restartLabel = "New interview",
}: {
  report: Report;
  onRestart: () => void;
  restartLabel?: string;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between p-5 pb-3">
        <h1 className="text-lg font-semibold">Feedback report</h1>
        <button
          onClick={onRestart}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-500"
        >
          {restartLabel}
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-6 text-sm">
        {/* Overall */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold text-indigo-300">
              {report.overall_score}
            </span>
            <span className="text-slate-500">/ 10 overall</span>
          </div>
          <p className="mt-2 text-slate-300">{report.summary}</p>
        </div>

        {/* Competencies */}
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Competencies
          </h2>
          <div className="space-y-3">
            {report.competencies.map((c, i) => (
              <div key={i}>
                <div className="mb-1 flex justify-between">
                  <span className="font-medium text-slate-200">{c.name}</span>
                  <span className="text-slate-400">{c.score}/5</span>
                </div>
                <ScoreBar score={c.score} max={5} />
                <p className="mt-1 text-xs text-slate-400">{c.comment}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Strengths */}
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-400">
            Strengths
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            {report.strengths.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </section>

        {/* Improvements */}
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-amber-400">
            Areas to improve
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            {report.improvements.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </section>

        {/* Sample answers */}
        {report.sample_answers.length > 0 && (
          <section>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Stronger answers
            </h2>
            <div className="space-y-3">
              {report.sample_answers.map((s, i) => (
                <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-3">
                  <p className="text-xs font-medium text-slate-400">Q: {s.question}</p>
                  <p className="mt-1 text-slate-300">{s.suggestion}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
