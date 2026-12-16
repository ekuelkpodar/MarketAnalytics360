"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { NAV, type NavItem } from "./nav";

/** A keyboard-first page finder: type, arrow to a page, press Enter. */
export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <Palette onClose={onClose} />;
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NAV.flatMap((g) => g.items.map((item) => ({ ...item, group: g.label }))).filter(
      (p) => !q || `${p.label} ${p.description} ${p.keywords ?? ""} ${p.group}`.toLowerCase().includes(q)
    );
  }, [query]);
  const current = Math.min(index, Math.max(results.length - 1, 0));

  const go = (p: NavItem) => {
    onClose();
    router.push(p.href as never);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search pages">
      <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl" data-testid="command-palette">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <MagnifyingGlassIcon className="h-5 w-5 text-slate-400" aria-hidden />
          <input
            ref={input}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex(Math.min(current + 1, results.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex(Math.max(current - 1, 0));
              }
              if (e.key === "Enter" && results[current]) go(results[current]);
            }}
            placeholder="Search pages: regimes, trade, backtest…"
            className="h-14 w-full !rounded-none !border-0 !bg-transparent text-base text-slate-900 !shadow-none outline-none placeholder:text-slate-400 focus-visible:!ring-0 focus-visible:!ring-offset-0"
            aria-label="Search pages"
          />
          <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2" role="listbox">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No page matches “{query}”.</li>}
          {results.map((p, i) => {
            const Icon = p.icon;
            return (
              <li key={p.href} role="option" aria-selected={i === current}>
                <button
                  type="button"
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(p)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${i === current ? "bg-slate-100" : ""}`}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-emerald-300"><Icon className="h-[18px] w-[18px]" /></span>
                  <span className="flex-1">
                    <span className="block text-sm font-medium text-slate-900">{p.label}</span>
                    <span className="block text-xs text-slate-500">{p.description}</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{p.group}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
