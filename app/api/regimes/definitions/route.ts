import { NextResponse } from "next/server";
import { HISTORY, TAXONOMY } from "../../../../lib/research/regimes";

/** The regime taxonomy, historical eras and dated events. Static reference data. */
export function GET() {
  return NextResponse.json({ ...TAXONOMY, eras: HISTORY.eras, events: HISTORY.events });
}
