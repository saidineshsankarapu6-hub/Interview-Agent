import { useState } from "react";
import { createRoom } from "../lib/rooms";
import { suggestTopics } from "../lib/gd";

export function RoomSetup({
  onCreated,
  onJoin,
  onBack,
}: {
  onCreated: (code: string) => void;
  onJoin: (code: string) => void;
  onBack: () => void;
}) {
  const [topic, setTopic] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [loadingIdeas, setLoadingIdeas] = useState(false);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const room = await createRoom(topic.trim());
      onCreated(room.code);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const ideasFn = async () => {
    setLoadingIdeas(true);
    try {
      setIdeas(await suggestTopics(""));
    } catch {
      /* ignore */
    } finally {
      setLoadingIdeas(false);
    }
  };

  return (
    <div className="aurora flex h-full w-full flex-col gap-5 overflow-y-auto p-6 text-slate-100">
      <div className="mx-auto flex w-full max-w-lg animate-fade-up flex-col gap-5">
      <button onClick={onBack} className="self-start text-sm text-slate-400 hover:text-slate-200">
        ← Back
      </button>

      <div>
        <h1 className="font-display text-xl font-semibold">Live group room</h1>
        <p className="mt-1 text-sm text-slate-400">
          Host a real group discussion — invite friends with a link, an AI moderator runs it, and
          everyone gets evaluated at the end.
        </p>
      </div>

      {/* Create */}
      <div className="glass rounded-2xl p-5">
        <h2 className="text-sm font-semibold">Create a room</h2>
        <textarea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Discussion topic (leave blank for a default)…"
          className="mt-2 min-h-[64px] w-full resize-none rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-indigo-500"
        />
        <div className="mt-1.5 flex items-center justify-between">
          <button onClick={ideasFn} disabled={loadingIdeas} className="text-xs font-medium text-fuchsia-300 hover:text-fuchsia-200 disabled:opacity-50">
            {loadingIdeas ? "Thinking…" : "✨ Suggest topics"}
          </button>
        </div>
        {ideas.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ideas.map((t, i) => (
              <button key={i} onClick={() => setTopic(t)} className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-left text-xs text-slate-300 hover:border-fuchsia-500">
                {t}
              </button>
            ))}
          </div>
        )}
        {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        <button
          onClick={create}
          disabled={busy}
          className="btn-gradient mt-3 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create room & get invite link"}
        </button>
      </div>

      {/* Join */}
      <div className="glass rounded-2xl p-5">
        <h2 className="text-sm font-semibold">Join with a code</h2>
        <div className="mt-2 flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ROOM CODE"
            className="flex-1 rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm uppercase tracking-widest outline-none focus:border-indigo-500"
          />
          <button
            onClick={() => code.trim() && onJoin(code.trim())}
            className="rounded-md bg-slate-800 px-4 py-2.5 text-sm font-medium hover:bg-slate-700"
          >
            Join
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
