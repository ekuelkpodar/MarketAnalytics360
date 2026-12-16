import { NextResponse } from "next/server";
import { getPool } from "../../../lib/server/db";
import { getUsRegimes } from "../../../lib/server/research";
import { optionsFrom } from "../../../lib/server/researchApi";

export const dynamic = "force-dynamic";

/** U.S. regime history, latest calls with their evidence, transitions and the statistical cross-check. */
export async function GET(request: Request) {
  const o = optionsFrom(new URL(request.url).searchParams);
  if (typeof o === "string") return NextResponse.json({ error: o }, { status: 400 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected" });
  try {
    return NextResponse.json(await getUsRegimes(pool, o));
  } catch (err) {
    console.error("regimes query failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
