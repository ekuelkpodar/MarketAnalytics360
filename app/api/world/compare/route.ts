import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/server/db";
import { getCompare, parseAsOf } from "../../../../lib/server/world";
import { CompareResult, indicatorById, MAX_COMPARE } from "../../../../lib/world";

export const dynamic = "force-dynamic";

const empty = (status: CompareResult["status"]): CompareResult => ({ status, indicator: null, dataset: null, asOf: null, series: [] });

export async function GET(request: Request) {
  const url = new URL(request.url);
  const indicator = indicatorById(url.searchParams.get("indicator") ?? "");
  if (!indicator) return NextResponse.json({ error: "Unknown indicator." }, { status: 404 });
  const countries = (url.searchParams.get("countries") ?? "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{3}$/.test(c))
    .slice(0, MAX_COMPARE);
  if (countries.length === 0) return NextResponse.json({ error: "Name at least one country." }, { status: 400 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ ...empty("not_connected"), indicator });
  try {
    return NextResponse.json(await getCompare(pool, indicator, countries, parseAsOf(url.searchParams.get("asOf"))));
  } catch (err) {
    console.error("compare query failed", err);
    return NextResponse.json({ ...empty("error"), indicator }, { status: 500 });
  }
}
