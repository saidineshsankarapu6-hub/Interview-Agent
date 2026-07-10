import { useState } from "react";
import { useAuth } from "../lib/auth";

export function Auth() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") await login(email.trim(), password);
      else await register(email.trim(), password, name.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="aurora flex h-full w-full items-center justify-center p-6 text-slate-100">
      <div className="grid w-full max-w-5xl items-center gap-10 lg:grid-cols-2">
        {/* Brand / pitch */}
        <div className="hidden animate-fade-up flex-col gap-6 lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-2xl shadow-lg shadow-fuchsia-500/30">
              🎙️
            </div>
            <span className="font-display text-xl font-bold">Interview Coach</span>
          </div>
          <h1 className="font-display text-5xl font-extrabold leading-[1.05]">
            Practice interviews that feel <span className="text-gradient">real</span>.
          </h1>
          <p className="max-w-md text-slate-400">
            Live voice mock interviews, AI-panel group discussions, and multiplayer rooms — each
            scored with specific, actionable feedback.
          </p>
          <div className="flex flex-wrap gap-2 text-sm">
            {["🎤 Voice interviews", "👥 Group discussions", "🔗 Live rooms", "📊 Scored reports"].map((t) => (
              <span key={t} className="glass rounded-full px-3 py-1.5 text-slate-300">
                {t}
              </span>
            ))}
          </div>
        </div>

        {/* Auth card */}
        <div className="glass mx-auto w-full max-w-sm animate-fade-up rounded-3xl p-7">
          <div className="mb-6 text-center lg:hidden">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-xl">
              🎙️
            </div>
            <h1 className="font-display text-2xl font-bold">Interview Coach</h1>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-black/30 p-1 text-sm">
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`rounded-lg py-2 font-medium transition ${
                  mode === m ? "btn-gradient text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {m === "login" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-3">
            {mode === "register" && <Input value={name} onChange={setName} placeholder="Your name" autoComplete="name" />}
            <Input value={email} onChange={setEmail} type="email" required placeholder="Email" autoComplete="email" />
            <Input
              value={password}
              onChange={setPassword}
              type="password"
              required
              minLength={6}
              placeholder="Password (min 6 characters)"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="btn-gradient w-full rounded-xl px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
          <p className="mt-4 text-center text-xs text-slate-500">
            Your first session is on us — no card required.
          </p>
        </div>
      </div>
    </div>
  );
}

function Input({
  value,
  onChange,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <input
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm outline-none transition focus:border-indigo-400/70 focus:bg-black/40"
    />
  );
}
