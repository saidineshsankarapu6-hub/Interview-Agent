import { useEffect, useState } from "react";
import { getRoom, type RoomInfo } from "../lib/rooms";
import { Room } from "./Room";

/** Lets anyone with the link pick a display name, then enter the live room. */
export function RoomGate({
  code,
  defaultName,
  onExit,
}: {
  code: string;
  defaultName: string;
  onExit: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [joined, setJoined] = useState(false);
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getRoom(code)
      .then(setInfo)
      .catch(() => setError("This room doesn't exist or has already closed."));
  }, [code]);

  if (joined) return <Room code={code} name={name.trim() || "Guest"} onExit={onExit} />;

  return (
    <div className="aurora flex h-full w-full items-center justify-center p-6 text-slate-100">
      <div className="glass w-full max-w-sm animate-fade-up rounded-3xl p-7 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-xl">
          👥
        </div>
        <h1 className="text-xl font-bold">Join group discussion</h1>
        <div className="mt-1 text-sm text-slate-400">Room {code}</div>
        {info && <p className="mt-2 text-sm text-slate-300">Topic: {info.topic}</p>}
        {error ? (
          <div className="mt-6">
            <p className="text-sm text-red-300">{error}</p>
            <button onClick={onExit} className="mt-4 rounded-md bg-slate-800 px-4 py-2 text-sm hover:bg-slate-700">
              Back
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-3 text-left">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your display name"
              className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-indigo-500"
            />
            <button
              onClick={() => setJoined(true)}
              disabled={name.trim().length === 0}
              className="btn-gradient w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              Join discussion
            </button>
            <button onClick={onExit} className="w-full rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-400 hover:border-slate-500">
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
