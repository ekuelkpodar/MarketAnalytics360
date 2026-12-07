import { NextResponse } from "next/server";
import { getIndustryData } from "../../../../../lib/dataLoader";
import { IndustryObserved } from "../../../../../lib/observedTypes";
import { getPool } from "../../../../../lib/server/db";
import { getIndustryObserved } from "../../../../../lib/server/industrySeries";

export const dynamic = "force-dynamic";

const empty = (status: IndustryObserved["status"]): IndustryObserved => ({
  status,
  naicsVersion: 2022,
  mappingNote: null,
  dataset: null,
  annualDataset: null,
  valueAddedDataset: null,
  naics: []
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getIndustryData(id)) {
    return NextResponse.json({ error: "Unknown industry." }, { status: 404 });
  }
  const pool = getPool();
  if (!pool) return NextResponse.json(empty("not_connected"));
  try {
    return NextResponse.json(await getIndustryObserved(pool, id));
  } catch (err) {
    console.error("observed series query failed", err);
    return NextResponse.json(empty("error"), { status: 500 });
  }
}
