import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/server/db";
import { getWorldPulse } from "../../../../lib/server/world";
import { WorldPulse } from "../../../../lib/world";

export const dynamic = "force-dynamic";

const empty = (status: WorldPulse["status"]): WorldPulse => ({ status, changes: [], commodities: [], commodityDataset: null, datasets: [] });

export async function GET() {
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getWorldPulse(pool));
  } catch (err) {
    console.error("world pulse query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
