import { NextResponse } from "next/server";
import { getIndustryData } from "../../../../../lib/dataLoader";
import { IndustryInternational } from "../../../../../lib/international";
import { getPool } from "../../../../../lib/server/db";
import { getIndustryInternational } from "../../../../../lib/server/international";

export const dynamic = "force-dynamic";

const empty = (status: IndustryInternational["status"]): IndustryInternational => ({ status, divisions: [], sections: [], tables: [] });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getIndustryData(id)) return NextResponse.json({ error: "Unknown industry." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getIndustryInternational(pool, id));
  } catch (err) {
    console.error("international query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
