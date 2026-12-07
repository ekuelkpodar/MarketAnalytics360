import { NextResponse } from "next/server";
import { WorldSummary } from "../../../../lib/overview";
import { getPool } from "../../../../lib/server/db";
import { getWorldSummary } from "../../../../lib/server/overview";

export const dynamic = "force-dynamic";

const empty = (status: WorldSummary["status"]): WorldSummary => ({ status, headlines: [], breadth: [], regions: [], cycle: { year: null, points: [] }, policy: [], changes: [], datasets: [] });

export async function GET() {
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getWorldSummary(pool));
  } catch (err) {
    console.error("world summary query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
