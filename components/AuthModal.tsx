import { useState } from "react";
import { getBrowserSupabase } from "../lib/supabase/browser";
import { AppUser } from "../lib/useSession";

interface Props {
  open: boolean;
  mode: "supabase" | "demo";
  onClose: () => void;
  /** Demo mode only: called with the display name. Real sign-in updates the session itself. */
  onDemoStart: (user: AppUser) => void;
}

const inputClass = "mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none";

export default function AuthModal({ open, mode, onClose, onDemoStart }: Props) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/70 px-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === "demo" ? "Start a demo session" : "Sign in"}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        {mode === "demo" ? <DemoForm onClose={onClose} onDemoStart={onDemoStart} /> : <AccountForm onClose={onClose} />}
      </div>
    </div>
  );
}

function Header({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">{eyebrow}</div>
        <div className="text-xl font-semibold text-slate-900">{title}</div>
      </div>
      <button onClick={onClose} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50">
        Close
      </button>
    </div>
  );
}

/** Real accounts through Supabase Auth: email and password, with email confirmation. */
function AccountForm({ onClose }: { onClose: () => void }) {
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (creating) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` }
        });
        if (error) throw error;
        if (data.session) onClose();
        else setNotice("Check your email for a confirmation link, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Header eyebrow={creating ? "Create account" : "Welcome back"} title={creating ? "Sign up" : "Sign in"} onClose={onClose} />
      <form className="mt-4 space-y-3" onSubmit={submit}>
        <label className="block text-sm font-medium text-slate-700">
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Password
          <input
            type="password"
            required
            minLength={8}
            autoComplete={creating ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
        </label>
        {error && <div role="alert" className="text-sm text-red-600">{error}</div>}
        {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-700 disabled:bg-emerald-300"
        >
          {busy ? "Working..." : creating ? "Create account" : "Sign in"}
        </button>
      </form>
      <button
        onClick={() => {
          setCreating((v) => !v);
          setError(null);
          setNotice(null);
        }}
        className="mt-3 text-sm font-semibold text-emerald-700 hover:underline">
        {creating ? "Already have an account? Sign in" : "New here? Create an account"}
      </button>
    </>
  );
}

/**
 * Demo session, used only when Supabase is not configured. This is not authentication:
 * nothing is verified and the name is kept in this browser's localStorage.
 */
function DemoForm({ onClose, onDemoStart }: { onClose: () => void; onDemoStart: (user: AppUser) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onDemoStart({ name: name.trim() || "Guest", email: email.trim() });
    onClose();
  };

  return (
    <>
      <Header eyebrow="Demo session" title="Open the console" onClose={onClose} />
      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        This is not a real account. Nothing is verified and no password is needed. Your name stays in this browser only.
      </p>
      <form className="mt-4 space-y-3" onSubmit={submit}>
        <label className="block text-sm font-medium text-slate-700">
          Display name (optional)
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Guest" />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Email (optional)
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@company.com" />
        </label>
        <button type="submit" className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-700">
          Start demo session
        </button>
      </form>
    </>
  );
}
