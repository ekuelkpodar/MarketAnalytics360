import { NextResponse } from "next/server";
import { RiskMap, riskToCsv } from "../../../lib/risk";
import { getPool } from "../../../lib/server/db";
import { getRiskMap } from "../../../lib/server/risk";

export const dynamic = "force-dynamic";

const empty = (status: RiskMap["status"]): RiskMap => ({ status, columns: [], rows: [], datasets: [] });

export async function GET(request: Request) {
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    const map = await getRiskMap(pool);
    if (new URL(request.url).searchParams.get("format") === "csv") {
      return new NextResponse(riskToCsv(map), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="pressure-points.csv"' } });
    }
    return NextResponse.json(map);
  } catch (err) {
    console.error("risk query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
