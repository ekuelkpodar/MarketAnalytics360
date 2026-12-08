import { NextResponse } from "next/server";
import { getPool } from "../../../lib/server/db";
import { getFuelScenario, getInputScenario, getMarketScenario, getScenarioOptions } from "../../../lib/server/scenarios";

export const dynamic = "force-dynamic";

/** A percentage between -100 and 300; anything else falls back to the default. */
function percent(value: string | null, fallback: number): number {
  const n = Number(value);
  return value !== null && value !== "" && Number.isFinite(n) && n >= -100 && n <= 300 ? n : fallback;
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const kind = q.get("kind") ?? "options";
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected", rows: [], markets: [], products: [], sources: [] });
  try {
    if (kind === "options") return NextResponse.json(await getScenarioOptions(pool));
    if (kind === "fuel") return NextResponse.json(await getFuelScenario(pool, percent(q.get("pct"), 20)));
    if (kind === "market") {
      const market = q.get("market") ?? "";
      if (!/^[A-Z]{3}$/.test(market)) return NextResponse.json({ error: "Unknown market." }, { status: 404 });
      return NextResponse.json(await getMarketScenario(pool, market, percent(q.get("pct"), 10)));
    }
    if (kind === "input") {
      const product = q.get("product") ?? "";
      if (!/^[A-Za-z0-9]{2,12}$/.test(product)) return NextResponse.json({ error: "Unknown product." }, { status: 404 });
      return NextResponse.json(await getInputScenario(pool, product, percent(q.get("pct"), 20)));
    }
    return NextResponse.json({ error: "Unknown scenario." }, { status: 404 });
  } catch (err) {
    console.error("scenario query failed", err);
    return NextResponse.json({ status: "error", rows: [], markets: [], products: [], sources: [] }, { status: 500 });
  }
}
