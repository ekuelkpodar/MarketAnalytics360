import { NextResponse } from "next/server";
import { getIndustryData } from "../../../../../lib/dataLoader";
import { getPool } from "../../../../../lib/server/db";
import { getCountryDetail, parseAsOf } from "../../../../../lib/server/world";
import { CountryDetail } from "../../../../../lib/world";

export const dynamic = "force-dynamic";

const empty = (status: CountryDetail["status"]): CountryDetail => ({ status, country: null, asOf: null, series: [], cycle: null, datasets: [], sectors: [] });

export async function GET(request: Request, { params }: { params: Promise<{ iso3: string }> }) {
  const { iso3 } = await params;
  if (!/^[A-Za-z]{3}$/.test(iso3)) return NextResponse.json({ error: "Unknown country." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    const asOf = parseAsOf(new URL(request.url).searchParams.get("asOf"));
    const detail = await getCountryDetail(pool, iso3.toUpperCase(), asOf, (id) => getIndustryData(id)?.industry.name ?? null);
    return NextResponse.json(detail, { status: detail.country ? 200 : 404 });
  } catch (err) {
    console.error("country query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
