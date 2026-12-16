import { NextResponse } from "next/server";
import { getPool } from "../../../../lib/server/db";
import { getCountryRegimes } from "../../../../lib/server/research";
import { optionsFrom } from "../../../../lib/server/researchApi";

export const dynamic = "force-dynamic";

/** Current regime calls by country. `?country=ISO3` returns one country with its history. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const o = optionsFrom(params);
  if (typeof o === "string") return NextResponse.json({ error: o }, { status: 400 });
  const country = params.get("country");
  if (country !== null && !/^[A-Z]{3}$/.test(country)) return NextResponse.json({ error: "Unknown country." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected", countries: [] });
  try {
    const all = await getCountryRegimes(pool, o);
    if (country) {
      const one = all.countries.find((c) => c.iso3 === country);
      return one ? NextResponse.json({ ...all, countries: [one] }) : NextResponse.json({ error: "No regime inputs for this country." }, { status: 404 });
    }
    return NextResponse.json({ ...all, countries: all.countries.map(({ history, ...c }) => ({ ...c, history: history.slice(-60) })) });
  } catch (err) {
    console.error("country regimes query failed", err);
    return NextResponse.json({ status: "error", countries: [] }, { status: 500 });
  }
}
