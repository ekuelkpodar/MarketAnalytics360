import { NextResponse } from "next/server";
import { getIndustryData } from "../../../../../lib/dataLoader";
import { IndustryLinkages } from "../../../../../lib/linkages";
import { getPool } from "../../../../../lib/server/db";
import { getIndustryLinkages } from "../../../../../lib/server/linkages";

export const dynamic = "force-dynamic";

const empty = (status: IndustryLinkages["status"]): IndustryLinkages => ({ status, year: null, dataset: null, blocks: [] });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getIndustryData(id)) return NextResponse.json({ error: "Unknown industry." }, { status: 404 });
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getIndustryLinkages(pool, id));
  } catch (err) {
    console.error("linkages query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
