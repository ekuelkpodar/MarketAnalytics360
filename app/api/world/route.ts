import { NextResponse } from "next/server";
import { getPool } from "../../../lib/server/db";
import { getWorldOverview, parseAsOf } from "../../../lib/server/world";
import { indicatorById, overviewToCsv, WorldOverview } from "../../../lib/world";

export const dynamic = "force-dynamic";

const empty = (status: WorldOverview["status"]): WorldOverview => ({ status, indicator: null, dataset: null, asOf: null, countries: [], aggregates: [], outdated: [] });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const indicator = indicatorById(url.searchParams.get("indicator") ?? "gdp_growth");
  if (!indicator) return NextResponse.json({ error: "Unknown indicator." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ ...empty("not_connected"), indicator });
  try {
    const overview = await getWorldOverview(pool, indicator, parseAsOf(url.searchParams.get("asOf")));
    if (url.searchParams.get("format") === "csv") {
      return new NextResponse(overviewToCsv(overview), {
        headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="world-${indicator.id}-${overview.asOf ?? "latest"}.csv"` }
      });
    }
    return NextResponse.json(overview);
  } catch (err) {
    console.error("world overview query failed", err);
    return NextResponse.json({ ...empty("error"), indicator }, { status: 500 });
  }
}
