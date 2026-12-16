"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bars3Icon, MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import CommandPalette from "./CommandPalette";
import { activeHref, NAV } from "./nav";

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="MarketAnalytics360 home">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-[13px] font-bold text-slate-950 shadow-lg shadow-emerald-500/20">360</span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-tight text-white">MarketAnalytics360</span>
        <span className="block text-[11px] text-slate-400">Economy · industry · markets</span>
      </span>
    </Link>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "/";
  const active = activeHref(pathname);
  return (
    <nav aria-label="Main" className="space-y-4">
      {NAV.map((group) => (
        <div key={group.label}>
          <div className="px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{group.label}</div>
          <ul className="mt-1 space-y-0.5">
            {group.items.map((item) => {
              const on = item.href === active;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href as never}
                    onClick={onNavigate}
                    aria-current={on ? "page" : undefined}
                    className={`group flex items-center gap-3 rounded-lg px-3 py-[7px] text-sm font-medium transition ${
                      on ? "bg-white/10 text-white shadow-inner" : "text-slate-300 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${on ? "text-emerald-300" : "text-slate-500 group-hover:text-slate-300"}`} aria-hidden />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-slate-400 transition hover:border-white/20 hover:text-slate-200"
      data-testid="open-search"
    >
      <MagnifyingGlassIcon className="h-4 w-4" aria-hidden />
      <span className="flex-1">Jump to…</span>
      <kbd className="rounded border border-white/15 px-1.5 text-[10px] font-medium text-slate-400">⌘K</kbd>
    </button>
  );
}

/** Sidebar on large screens, a top bar with a drawer on small ones, and a ⌘K page search everywhere. */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const pathname = usePathname() ?? "/";
  // The OS prototype has its own ⌘K command list; leave the shortcut to it there.
  const ownShortcut = pathname.startsWith("/os");

  useEffect(() => {
    if (ownShortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ownShortcut]);

  return (
    <div className="min-h-screen">
      <a href="#content" className="sr-only z-50 rounded bg-white px-3 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/5 bg-slate-950 px-3 py-5 lg:flex print:hidden" data-testid="app-sidebar">
        <div className="px-2"><Brand /></div>
        <div className="mt-4 px-1"><SearchButton onOpen={() => setSearch(true)} /></div>
        <div className="mt-5 flex-1 overflow-y-auto pr-1"><NavLinks /></div>
        <p className="mt-3 hidden border-t border-white/5 px-3 pt-3 text-[11px] leading-snug text-slate-500 [@media(min-height:860px)]:block">
          Every figure is labeled by what it is. Missing data stays missing.
        </p>
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-white/5 bg-slate-950/95 px-4 py-3 backdrop-blur lg:hidden print:hidden">
        <Brand />
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setSearch(true)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Search pages">
            <MagnifyingGlassIcon className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => setDrawer(true)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10" aria-label="Open menu">
            <Bars3Icon className="h-6 w-6" />
          </button>
        </div>
      </header>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col bg-slate-950 px-3 py-5 shadow-2xl">
            <div className="flex items-center justify-between px-2">
              <Brand />
              <button type="button" onClick={() => setDrawer(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10" aria-label="Close menu">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-6 flex-1 overflow-y-auto"><NavLinks onNavigate={() => setDrawer(false)} /></div>
          </div>
        </div>
      )}

      <div id="content" className="lg:pl-64 print:pl-0">
        {children}
      </div>

      <CommandPalette open={search} onClose={() => setSearch(false)} />
    </div>
  );
}
