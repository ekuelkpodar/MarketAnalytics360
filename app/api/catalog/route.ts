import { NextResponse } from "next/server";
import { DataCatalog } from "../../../lib/catalog";
import { getDataCatalog } from "../../../lib/server/catalog";
import { getPool } from "../../../lib/server/db";

export const dynamic = "force-dynamic";

const empty = (status: DataCatalog["status"]): DataCatalog => ({ status, indicators: [], datasets: [], coverage: [] });

export async function GET() {
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getDataCatalog(pool));
  } catch (err) {
    console.error("catalog query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
