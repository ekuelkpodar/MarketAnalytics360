import type { Metadata } from "next";
import { Suspense } from "react";
import LinksView from "../../components/LinksView";

export const metadata: Metadata = {
  title: "Connections · MarketAnalytics360",
  description: "Goods trade between economies: the largest flows, who relies on whom, and whose partners are few."
};

export default function LinksPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}>
      <LinksView />
    </Suspense>
  );
}
