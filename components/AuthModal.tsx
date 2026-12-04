import { useEffect, useState } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  onAuthed: (user: { name: string; email: string }) => void;
}

/**
 * Demo session only. This is not authentication: nothing is verified, no password is
 * collected, and the name is kept in this browser's localStorage. Real sign-in arrives with
 * the backend in Phase 1 of docs/ROADMAP.md.
 */
export default function AuthModal({ open, onClose, onAuthed }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const user = { name: name.trim() || "Guest", email: email.trim() };
    try {
      localStorage.setItem("ma360_user", JSON.stringify(user));
    } catch {
      setError("Could not save the session in this browser. Continuing without saving.");
    }
    onAuthed(user);
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/70 px-4">
      <div role="dialog" aria-modal="true" aria-label="Start a demo session" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">Demo session</div>
            <div className="text-xl font-semibold text-slate-900">Open the console</div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          This is not a real account. Nothing is verified and no password is needed. Your name stays in this browser
          only.
        </p>
        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Display name (optional)
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              placeholder="Guest"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Email (optional)
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              placeholder="you@company.com"
            />
          </label>
          {error && <div className="text-sm text-red-600">{error}</div>}
          <button
            type="submit"
            className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-700"
          >
            Start demo session
          </button>
        </form>
      </div>
    </div>
  );
}
