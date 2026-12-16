import { NextResponse } from "next/server";
import { getPool } from "../../../lib/server/db";
import { referenceSpecs, runPortfolios } from "../../../lib/server/research";
import { DRAGON_REFERENCE, LONG_VOL_DEFAULTS, SLEEVE_DOCS, TREND_DEFAULTS } from "../../../lib/research/sleeves";

export const dynamic = "force-dynamic";

/** The published reference allocation and the default reconstruction against benchmarks. */
export async function GET(request: Request) {
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected", reference: DRAGON_REFERENCE, docs: SLEEVE_DOCS });
  const trend = new URL(request.url).searchParams.get("trend") === "synthetic" ? "synthetic" : "aqr";
  try {
    const run = await runPortfolios(pool, referenceSpecs(), undefined, trend === "synthetic" ? { trend: "synthetic", longVol: LONG_VOL_DEFAULTS, trendOptions: TREND_DEFAULTS } : undefined);
    return NextResponse.json({ ...run, docs: SLEEVE_DOCS });
  } catch (err) {
    console.error("dragon run failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
