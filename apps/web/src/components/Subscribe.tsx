import { useEffect, useState } from "react";
import {
  getBillingInfo,
  getEntitlement,
  myPaymentRequests,
  submitPayment,
  type BillingInfo,
  type Plan,
  type PaymentRequestOut,
} from "../lib/api";

export function Subscribe({ onBack, onActivated }: { onBack: () => void; onActivated: () => void }) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [credits, setCredits] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [pending, setPending] = useState<PaymentRequestOut | null>(null);
  const [txn, setTxn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getEntitlement()
      .then((e) => {
        setPlans(e.plans);
        setCredits(e.credits);
        setSelected((s) => s ?? e.plans.find((p) => p.tag === "Popular")?.id ?? e.plans[0]?.id ?? null);
      })
      .catch(() => {});
    myPaymentRequests()
      .then((rs) => {
        const p = rs.find((r) => r.status === "pending");
        if (p) setPending(p);
      })
      .catch(() => {});
  }, []);

  // Load the QR for the selected plan.
  useEffect(() => {
    if (!selected || pending) return;
    setInfo(null);
    getBillingInfo(selected).then(setInfo).catch(() => {});
  }, [selected, pending]);

  const copyUpi = async () => {
    if (!info) return;
    try {
      await navigator.clipboard.writeText(info.upi_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const submit = async () => {
    if (!selected) return;
    if (txn.trim().length < 3) {
      setError("Enter the UPI reference / UTR number from your payment app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setPending(await submitPayment(selected, txn.trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const plan = plans.find((p) => p.id === selected);

  return (
    <div className="aurora h-full w-full overflow-y-auto text-slate-100">
      <div className="mx-auto max-w-lg animate-fade-up p-6">
        <button onClick={onBack} className="mb-5 text-sm text-slate-400 hover:text-slate-200">
          ← Back
        </button>

        <h1 className="font-display text-2xl font-bold">Buy interview credits</h1>
        <p className="mt-1 text-sm text-slate-400">
          You have <span className="font-semibold text-indigo-300">{credits}</span> credit
          {credits === 1 ? "" : "s"} left. Each interview or group discussion uses 1 credit.
        </p>

        {pending ? (
          <div className="mt-6 rounded-2xl border border-amber-700/50 bg-amber-950/30 p-6 text-center">
            <div className="text-3xl">⏳</div>
            <h3 className="mt-2 font-semibold text-amber-300">Payment under review</h3>
            <p className="mt-1 text-sm text-slate-300">
              We received reference <span className="font-mono">{pending.txn_ref}</span> for{" "}
              {pending.credits} credits (₹{pending.amount}). An admin will verify it shortly and your
              credits will be added automatically.
            </p>
            <button
              onClick={() => {
                onActivated();
                onBack();
              }}
              className="mt-4 rounded-md bg-slate-800 px-4 py-2 text-sm hover:bg-slate-700"
            >
              Back to dashboard
            </button>
          </div>
        ) : (
          <>
            {/* Plan picker */}
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {plans.map((p) => {
                const active = p.id === selected;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelected(p.id)}
                    className={`relative overflow-hidden rounded-2xl border p-4 text-left transition ${
                      active
                        ? "border-indigo-400/70 bg-indigo-500/15 shadow-[0_0_0_1px_rgba(129,140,248,0.5),0_18px_40px_-20px_rgba(99,102,241,0.6)]"
                        : "glass hover:border-white/25"
                    }`}
                  >
                    {p.tag && (
                      <span className="absolute right-2 top-2 rounded-full bg-fuchsia-600/30 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-200">
                        {p.tag}
                      </span>
                    )}
                    <div className="font-display text-2xl font-black">₹{p.amount}</div>
                    <div className="mt-1 text-sm font-medium text-slate-200">{p.credits} interviews</div>
                    <div className="text-xs text-slate-500">
                      ₹{(p.amount / p.credits).toFixed(1)} each
                    </div>
                  </button>
                );
              })}
            </div>

            {/* QR + pay */}
            <div className="glass mt-5 rounded-2xl p-6">
              <div className="flex flex-col items-center gap-3">
                {info?.qr_data_url ? (
                  <img src={info.qr_data_url} alt="UPI QR" className="h-44 w-44 rounded-xl bg-white p-2" />
                ) : (
                  <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-slate-800 text-sm text-slate-500">
                    Loading QR…
                  </div>
                )}
                <div className="text-sm text-slate-300">
                  Pay <span className="font-bold text-slate-100">₹{plan?.amount ?? ""}</span> for{" "}
                  {plan?.credits} credits
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">
                  <span className="font-mono text-sm">{info?.upi_id ?? "…"}</span>
                  <button onClick={copyUpi} className="text-xs text-indigo-300 hover:text-indigo-200">
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                {info?.upi_uri && (
                  <a href={info.upi_uri} className="text-xs text-slate-400 underline hover:text-slate-200">
                    Open in a UPI app
                  </a>
                )}
              </div>

              <ol className="mt-5 space-y-2 text-sm text-slate-300">
                <Step n={1}>Scan the QR (or use the UPI ID) and pay ₹{plan?.amount ?? ""}.</Step>
                <Step n={2}>Copy the UPI reference / UTR number from your payment app.</Step>
                <Step n={3}>Paste it below — we verify it and add your credits.</Step>
              </ol>

              <input
                value={txn}
                onChange={(e) => setTxn(e.target.value)}
                placeholder="UPI reference / UTR number"
                className="mt-4 w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-sm outline-none focus:border-indigo-500"
              />
              {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
              <button
                onClick={submit}
                disabled={busy}
                className="btn-gradient mt-3 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? "Submitting…" : "I've paid — submit for verification"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}
