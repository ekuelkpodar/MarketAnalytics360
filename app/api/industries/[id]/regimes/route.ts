import { NextResponse } from "next/server";
import { getIndustryData } from "../../../../../lib/dataLoader";
import { getPool } from "../../../../../lib/server/db";
import { getIndustryResearch, industryList } from "../../../../../lib/server/research";

export const dynamic = "force-dynamic";

/** One industry's regime evidence: mapping, regime cells, factor exposures, resilience and hypotheses. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getIndustryData(id)) return NextResponse.json({ error: "Unknown industry." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected" });
  try {
    const r = await getIndustryResearch(pool, industryList());
    const row = r.rows.find((x) => x.industryId === id);
    const ranked = r.rows.filter((x) => x.resilience);
    return NextResponse.json({
      status: r.status, model: r.model, taxonomyVersion: r.taxonomyVersion, regimes: r.regimes, method: r.method, datasets: r.datasets,
      resilienceComponents: r.resilienceComponents, rankedIndustries: ranked.length, row,
      overlapsWith: row?.overlapGroup ? r.rows.filter((x) => x.overlapGroup === row.overlapGroup && x.industryId !== id).map((x) => ({ id: x.industryId, name: x.name })) : []
    });
  } catch (err) {
    console.error("industry regimes failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
