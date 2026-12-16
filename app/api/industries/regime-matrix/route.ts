import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/server/db";
import { getIndustryResearch, industryList, matrixToCsv } from "../../../../lib/server/research";

export const dynamic = "force-dynamic";

const METRICS = ["relativeMean", "absoluteMean", "realMean", "classification"] as const;

/** Every industry against every detectable regime. `?format=csv&metric=relativeMean` downloads it. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const metric = (params.get("metric") ?? "relativeMean") as (typeof METRICS)[number];
  if (!METRICS.includes(metric)) return NextResponse.json({ error: `metric must be one of ${METRICS.join(", ")}` }, { status: 400 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected", rows: [] });
  try {
    const research = await getIndustryResearch(pool, industryList());
    if (params.get("format") === "csv") {
      return new NextResponse(matrixToCsv(research, metric), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="industry-regime-matrix-${metric}.csv"` } });
    }
    return NextResponse.json(research);
  } catch (err) {
    console.error("regime matrix failed", err);
    return NextResponse.json({ status: "error", rows: [] }, { status: 500 });
  }
}
