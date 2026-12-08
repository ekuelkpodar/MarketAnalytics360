import { NextResponse } from "next/server";
import { getPool } from "../../../lib/server/db";
import { getCountryLinks, getGlobalLinks } from "../../../lib/server/links";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const country = new URL(request.url).searchParams.get("country");
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected" });
  if (country !== null && !/^[A-Z]{3}$/.test(country)) return NextResponse.json({ error: "Unknown country." }, { status: 404 });
  try {
    return NextResponse.json(country ? await getCountryLinks(pool, country) : await getGlobalLinks(pool));
  } catch (err) {
    console.error("links query failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
