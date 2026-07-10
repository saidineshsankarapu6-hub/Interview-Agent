import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { deleteSession, listSessions, type Entitlement, type SessionSummary } from "../lib/api";

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function fmtDuration(sec: number): string {
  const m = Math.round(sec / 60);
  return m <= 0 ? "<1 min" : `${m} min`;
}

export function Home({
  entitlement,
  onStartInterview,
  onStartGroup,
  onStartRoom,
  onOpenSession,
  onUpgrade,
  onOpenAdmin,
}: {
  entitlement: Entitlement | null;
  onStartInterview: () => void;
  onStartGroup: () => void;
  onStartRoom: () => void;
  onOpenSession: (id: number) => void;
  onUpgrade: () => void;
  onOpenAdmin: () => void;
}) {
  const { user, logout } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listSessions()
      .then(setSessions)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const remove = async (id: number) => {
    setSessions((s) => s.filter((x) => x.id !== id));
    try {
      await deleteSession(id);
    } catch {
      /* ignore */
    }
  };

  const avg =
    sessions.length > 0
      ? (sessions.reduce((a, s) => a + s.overall_score, 0) / sessions.length).toFixed(1)
      : "—";
  const credits = entitlement?.credits ?? 0;
  const freeLeft = entitlement?.free_left ?? 0;
  const total = credits + freeLeft;

  return (
    <div className="aurora h-full w-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl animate-fade-up flex-col gap-6 p-6 sm:p-10 text-slate-100">
        {/* Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-lg shadow-lg shadow-fuchsia-500/20">
              🎙️
            </div>
            <div>
              <p className="text-xs text-slate-400">Welcome back</p>
              <h1 className="font-display text-xl font-bold">{user?.name || user?.email}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {entitlement?.is_admin && (
              <button
                onClick={onOpenAdmin}
                className="rounded-xl border border-indigo-400/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/20"
              >
                ⚙ Admin
              </button>
            )}
            <button
              onClick={logout}
              className="rounded-xl border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-white/25"
            >
              Sign out
            </button>
          </div>
        </header>

        {/* Credits banner */}
        <button
          onClick={onUpgrade}
          className="ring-glow glass flex items-center justify-between overflow-hidden rounded-2xl p-4 text-left"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl">🎟️</span>
            <div>
              <div className="text-sm font-semibold">
                {entitlement?.is_admin ? "Admin — unlimited" : `${total} interview${total === 1 ? "" : "s"} left`}
              </div>
              <div className="text-xs text-slate-400">
                {entitlement?.is_admin
                  ? "Unlimited access"
                  : freeLeft > 0
                    ? `${freeLeft} free trial + ${credits} credits`
                    : `${credits} credits · tap to top up`}
              </div>
            </div>
          </div>
          {!entitlement?.is_admin && (
            <span className="btn-gradient rounded-lg px-3 py-1.5 text-xs font-semibold text-white">Buy credits</span>
          )}
        </button>

        {/* Mode cards */}
        <section className="grid gap-4 sm:grid-cols-2">
          <ModeCard
            onClick={onStartInterview}
            emoji="🎙️"
            glow="from-indigo-500/30"
            iconBg="from-indigo-500 to-violet-600"
            accent="text-indigo-300"
            title="Mock Interview"
            desc="A 1-on-1 voice interview with Maya, tailored to your role, JD & resume."
            cta="Start interview"
          />
          <ModeCard
            onClick={onStartGroup}
            emoji="👥"
            glow="from-fuchsia-500/30"
            iconBg="from-fuchsia-500 to-pink-600"
            accent="text-fuchsia-300"
            title="Group Discussion"
            desc="Debate a topic with an AI moderator and three distinct AI peers."
            cta="Start discussion"
          />
          <div className="sm:col-span-2">
            <ModeCard
              onClick={onStartRoom}
              emoji="🔗"
              glow="from-emerald-500/30"
              iconBg="from-emerald-500 to-teal-600"
              accent="text-emerald-300"
              title="Live Group Room — multiplayer"
              desc="Host a real discussion with friends over a shareable link, with live voice. An AI moderator runs it and evaluates everyone at the end."
              cta="Create or join a room"
              wide
            />
          </div>
        </section>

        {/* Stats */}
        <section className="grid grid-cols-3 gap-3">
          <Stat label="Sessions" value={String(sessions.length)} />
          <Stat label="Avg score" value={`${avg}${avg === "—" ? "" : " / 10"}`} />
          <Stat
            label="This week"
            value={String(sessions.filter((s) => Date.now() - new Date(s.created_at).getTime() < 7 * 864e5).length)}
          />
        </section>

        {/* History */}
        <section className="flex-1">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">Recent sessions</h2>
          {loading ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : sessions.length === 0 ? (
            <div className="glass rounded-2xl p-8 text-center text-sm text-slate-400">
              No sessions yet. Start your first interview or discussion above.
            </div>
          ) : (
            <ul className="space-y-2">
              {sessions.map((s) => (
                <li key={s.id} className="ring-glow glass flex items-center gap-3 rounded-2xl p-3">
                  <button onClick={() => onOpenSession(s.id)} className="flex flex-1 items-center gap-3 text-left">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/5 text-lg">
                      {s.kind === "group_discussion" ? "👥" : "🎙️"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-slate-200">
                        {s.kind === "group_discussion" ? s.topic || "Group discussion" : s.role || "Interview"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {fmtDate(s.created_at)} · {fmtDuration(s.elapsed_seconds)} · {s.difficulty}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-display text-lg font-bold text-indigo-300">{s.overall_score || "–"}</div>
                      <div className="text-[10px] text-slate-500">/ 10</div>
                    </div>
                  </button>
                  <button
                    onClick={() => remove(s.id)}
                    title="Delete"
                    className="shrink-0 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-white/5 hover:text-red-400"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function ModeCard({
  onClick,
  emoji,
  glow,
  iconBg,
  accent,
  title,
  desc,
  cta,
  wide,
}: {
  onClick: () => void;
  emoji: string;
  glow: string;
  iconBg: string;
  accent: string;
  title: string;
  desc: string;
  cta: string;
  wide?: boolean;
}) {
  return (
    <button onClick={onClick} className="ring-glow glass group relative w-full overflow-hidden rounded-2xl p-6 text-left">
      <div className={`pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-gradient-to-br ${glow} to-transparent blur-2xl`} />
      <div className={`relative mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${iconBg} text-xl shadow-lg`}>
        {emoji}
      </div>
      <h2 className="relative font-display text-lg font-bold">{title}</h2>
      <p className={`relative mt-1 ${wide ? "max-w-xl" : ""} text-sm text-slate-400`}>{desc}</p>
      <span className={`relative mt-3 inline-flex items-center gap-1 text-sm font-medium ${accent}`}>
        {cta}
        <span className="transition group-hover:translate-x-1">→</span>
      </span>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="font-display text-2xl font-bold text-slate-100">{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}
