import { useCallback, useEffect, useState } from "react";
import {
  adminApprove,
  adminCreatePlan,
  adminDeletePlan,
  adminGrant,
  adminListPayments,
  adminListPlans,
  adminListUsers,
  adminReject,
  adminUpdatePlan,
  type AdminPayment,
  type AdminPlan,
  type AdminUser,
} from "../lib/api";

type Section = "payments" | "plans" | "users";

export function Admin({ onBack }: { onBack: () => void }) {
  const [section, setSection] = useState<Section>("payments");
  return (
    <div className="aurora h-full w-full overflow-y-auto text-slate-100">
      <div className="mx-auto max-w-3xl animate-fade-up p-6">
        <div className="mb-5 flex items-center justify-between">
          <button onClick={onBack} className="text-sm text-slate-400 hover:text-slate-200">
            ← Dashboard
          </button>
          <h1 className="font-display text-lg font-semibold">Admin console</h1>
          <span className="w-16" />
        </div>

        <div className="mb-5 grid grid-cols-3 gap-1 rounded-lg bg-slate-900 p-1 text-sm">
          {(["payments", "plans", "users"] as Section[]).map((s) => (
            <button
              key={s}
              onClick={() => setSection(s)}
              className={`rounded-md py-2 font-medium capitalize transition ${
                section === s ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        {section === "payments" && <Payments />}
        {section === "plans" && <Plans />}
        {section === "users" && <Users />}
      </div>
    </div>
  );
}

/* ---------------------------------- Payments ---------------------------------- */
const PAY_TABS = ["pending", "approved", "rejected", "all"] as const;
function Payments() {
  const [tab, setTab] = useState<(typeof PAY_TABS)[number]>("pending");
  const [rows, setRows] = useState<AdminPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async (t: string) => {
    setLoading(true);
    try {
      setRows(await adminListPayments(t));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load(tab);
  }, [tab, load]);

  const act = async (id: number, approve: boolean) => {
    setBusyId(id);
    try {
      if (approve) await adminApprove(id);
      else await adminReject(id);
      await load(tab);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <div className="mb-4 grid grid-cols-4 gap-1 rounded-lg bg-slate-900/70 p-1 text-xs">
        {PAY_TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md py-1.5 font-medium capitalize ${
              tab === t ? "bg-slate-700 text-white" : "text-slate-400"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <Empty>No {tab === "all" ? "" : tab} payments.</Empty>
      ) : (
        <ul className="space-y-2">
          {rows.map((p) => (
            <li key={p.id} className="rounded-xl glass p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.user_email}</div>
                  <div className="mt-1 text-sm text-slate-300">
                    ₹{p.amount} · <span className="font-semibold text-indigo-300">{p.credits} credits</span> · ref{" "}
                    <span className="font-mono">{p.txn_ref}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {new Date(p.created_at).toLocaleString()}
                    {p.status === "approved" && <> · balance now {p.user_credits}</>}
                  </div>
                </div>
                <Pill status={p.status} />
              </div>
              {p.status === "pending" && (
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => act(p.id, true)}
                    disabled={busyId === p.id}
                    className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium hover:bg-emerald-500 disabled:opacity-50"
                  >
                    ✓ Approve &amp; grant {p.credits} credits
                  </button>
                  <button
                    onClick={() => act(p.id, false)}
                    disabled={busyId === p.id}
                    className="rounded-md border border-slate-700 px-3 py-2 text-sm hover:border-red-500 hover:text-red-300 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ----------------------------------- Plans ----------------------------------- */
const BLANK: Partial<AdminPlan> = { code: "", credits: 50, amount: 499, label: "", tag: "", active: true, sort: 0 };
function Plans() {
  const [rows, setRows] = useState<AdminPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<AdminPlan> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await adminListPlans());
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!editing) return;
    setError(null);
    try {
      if (editing.id) await adminUpdatePlan(editing.id, editing);
      else await adminCreatePlan(editing);
      setEditing(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const del = async (id: number) => {
    if (!confirm("Delete this plan?")) return;
    await adminDeletePlan(id);
    await load();
  };

  return (
    <>
      <div className="mb-3 flex justify-end">
        <button
          onClick={() => {
            setEditing({ ...BLANK });
            setError(null);
          }}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold hover:bg-indigo-500"
        >
          + New plan
        </button>
      </div>

      {editing && (
        <div className="mb-4 rounded-xl border border-indigo-700/50 bg-slate-900/60 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Code" value={editing.code ?? ""} disabled={!!editing.id}
              onChange={(v) => setEditing({ ...editing, code: v })} />
            <Field label="Credits" type="number" value={String(editing.credits ?? 0)}
              onChange={(v) => setEditing({ ...editing, credits: Number(v) })} />
            <Field label="Amount ₹" type="number" value={String(editing.amount ?? 0)}
              onChange={(v) => setEditing({ ...editing, amount: Number(v) })} />
            <Field label="Label" value={editing.label ?? ""}
              onChange={(v) => setEditing({ ...editing, label: v })} />
            <Field label="Tag" value={editing.tag ?? ""}
              onChange={(v) => setEditing({ ...editing, tag: v })} />
            <Field label="Sort" type="number" value={String(editing.sort ?? 0)}
              onChange={(v) => setEditing({ ...editing, sort: Number(v) })} />
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={editing.active ?? true}
              onChange={(e) => setEditing({ ...editing, active: e.target.checked })} />
            Active (shown to users)
          </label>
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button onClick={save} className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-semibold hover:bg-emerald-500">
              Save
            </button>
            <button onClick={() => setEditing(null)} className="rounded-md border border-slate-700 px-4 py-1.5 text-sm">
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl glass p-3">
              <div className="flex-1">
                <div className="font-medium">
                  {p.label || p.code}{" "}
                  {!p.active && <span className="text-xs text-slate-500">(hidden)</span>}
                  {p.tag && <span className="ml-2 rounded-full bg-fuchsia-600/25 px-2 py-0.5 text-[10px] text-fuchsia-200">{p.tag}</span>}
                </div>
                <div className="text-xs text-slate-500">
                  {p.code} · {p.credits} credits · ₹{p.amount}
                </div>
              </div>
              <button onClick={() => { setEditing(p); setError(null); }} className="rounded-md border border-slate-700 px-3 py-1 text-xs hover:border-slate-500">
                Edit
              </button>
              <button onClick={() => del(p.id)} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:text-red-400">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ----------------------------------- Users ----------------------------------- */
function Users() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [grantId, setGrantId] = useState<number | null>(null);
  const [grantAmt, setGrantAmt] = useState("50");

  const load = useCallback(async (query: string) => {
    setLoading(true);
    try {
      setRows(await adminListUsers(query));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => load(q), 250);
    return () => clearTimeout(t);
  }, [q, load]);

  const grant = async (id: number, mode: "add" | "set") => {
    await adminGrant(id, { credits: Number(grantAmt) || 0, mode });
    setGrantId(null);
    await load(q);
  };

  return (
    <>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by email or name…"
        className="mb-4 w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-indigo-500"
      />
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <Empty>No users.</Empty>
      ) : (
        <ul className="space-y-2">
          {rows.map((u) => (
            <li key={u.id} className="rounded-xl glass p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {u.email} {u.is_admin && <span className="text-xs text-indigo-300">· admin</span>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {u.name || "—"} · {u.sessions} sessions
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-lg font-bold text-indigo-300">{u.credits}</span>
                  <div className="text-[10px] text-slate-500">credits</div>
                </div>
                <button
                  onClick={() => setGrantId(grantId === u.id ? null : u.id)}
                  className="rounded-md border border-slate-700 px-3 py-1.5 text-xs hover:border-slate-500"
                >
                  Grant
                </button>
              </div>
              {grantId === u.id && (
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="number"
                    value={grantAmt}
                    onChange={(e) => setGrantAmt(e.target.value)}
                    className="w-24 rounded-md border border-slate-700 bg-slate-950 p-2 text-sm outline-none focus:border-indigo-500"
                  />
                  <button onClick={() => grant(u.id, "add")} className="rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold hover:bg-emerald-500">
                    Add credits
                  </button>
                  <button onClick={() => grant(u.id, "set")} className="rounded-md border border-slate-700 px-3 py-2 text-xs hover:border-slate-500">
                    Set to
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------------------------------- helpers ---------------------------------- */
function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  disabled?: boolean;
}) {
  return (
    <label className="text-xs text-slate-400">
      {label}
      <input
        type={type}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-sm text-slate-100 outline-none focus:border-indigo-500 disabled:opacity-50"
      />
    </label>
  );
}

function Pill({ status }: { status: string }) {
  const cls =
    status === "approved"
      ? "bg-emerald-600/20 text-emerald-300"
      : status === "rejected"
        ? "bg-red-600/20 text-red-300"
        : "bg-amber-600/20 text-amber-300";
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}>{status}</span>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-500">
      {children}
    </div>
  );
}
