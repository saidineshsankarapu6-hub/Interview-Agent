import { useEffect, useState } from "react";
import { warm, type Difficulty } from "../lib/interview";
import { PANEL, suggestTopics, type GdContext } from "../lib/gd";

const DIFFICULTIES: { value: Difficulty; label: string; hint: string }[] = [
  { value: "easy", label: "Easy", hint: "~5 min · gentle" },
  { value: "medium", label: "Medium", hint: "~8 min · lively" },
  { value: "hard", label: "Hard", hint: "~11 min · competitive" },
];

export function GroupSetup({
  candidateName,
  onStart,
  onBack,
}: {
  candidateName: string;
  onStart: (ctx: GdContext) => void;
  onBack: () => void;
}) {
  const [topic, setTopic] = useState("");
  const [role, setRole] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(false);

  useEffect(() => {
    warm();
    const id = setInterval(warm, 8000);
    return () => clearInterval(id);
  }, []);

  const loadTopics = async () => {
    setLoadingTopics(true);
    try {
      setSuggestions(await suggestTopics(role.trim()));
    } catch {
      /* ignore */
    } finally {
      setLoadingTopics(false);
    }
  };

  const canStart = topic.trim().length > 0;

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-y-auto p-6 text-slate-100">
      <button onClick={onBack} className="self-start text-xs text-slate-400 hover:text-slate-200">
        ← Back
      </button>

      <div>
        <h1 className="text-xl font-semibold">Group discussion</h1>
        <p className="mt-1 text-sm text-slate-400">
          You'll join a live discussion with a moderator and three AI peers.
        </p>
      </div>

      {/* Panel preview */}
      <div className="flex flex-wrap gap-2">
        {PANEL.map((p) => (
          <span
            key={p.id}
            className="flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.name} · {p.role}
          </span>
        ))}
      </div>

      <label className="text-sm font-medium">
        Topic <span className="text-red-400">*</span>
        <textarea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="e.g. Is remote work better for productivity?"
          className="mt-1 min-h-[64px] w-full resize-none rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-fuchsia-500"
        />
      </label>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs text-slate-400">Need ideas?</span>
          <button
            onClick={loadTopics}
            disabled={loadingTopics}
            className="text-xs font-medium text-fuchsia-300 hover:text-fuchsia-200 disabled:opacity-50"
          >
            {loadingTopics ? "Thinking…" : "✨ Suggest topics"}
          </button>
        </div>
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((t, i) => (
              <button
                key={i}
                onClick={() => setTopic(t)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-left text-xs text-slate-300 hover:border-fuchsia-500"
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>

      <label className="text-sm font-medium">
        Tailor topics to a role (optional)
        <input
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="e.g. Product Manager"
          className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-fuchsia-500"
        />
      </label>

      <div className="text-sm font-medium">
        Intensity
        <div className="mt-1 grid grid-cols-3 gap-2">
          {DIFFICULTIES.map((d) => (
            <button
              key={d.value}
              type="button"
              onClick={() => setDifficulty(d.value)}
              className={`rounded-md border p-2 text-left transition ${
                difficulty === d.value
                  ? "border-fuchsia-500 bg-fuchsia-600/20"
                  : "border-slate-700 hover:border-slate-500"
              }`}
            >
              <div className="text-sm font-semibold">{d.label}</div>
              <div className="text-[11px] text-slate-400">{d.hint}</div>
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={() => onStart({ topic: topic.trim(), difficulty, candidateName })}
        disabled={!canStart}
        className="btn-gradient rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        Join discussion
      </button>
    </div>
  );
}
