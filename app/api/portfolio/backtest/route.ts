import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "../../../../lib/server/db";
import { referenceSpecs, runPortfolios } from "../../../../lib/server/research";
import { costsSchema, limited, month, sleeveOptionsSchema, toSleeveOptions, weightsSchema } from "../../../../lib/server/researchApi";
import { PortfolioSpec } from "../../../../lib/research/portfolio";

export const dynamic = "force-dynamic";

const body = z.object({
  weights: weightsSchema,
  rebalance: z.enum(["monthly", "quarterly", "annual", "none"]).default("monthly"),
  leverage: z.number().min(0.5).max(3).default(1),
  volTarget: z.number().min(2).max(30).optional(),
  maxLeverage: z.number().min(1).max(3).default(2),
  costs: costsSchema,
  sleeves: sleeveOptionsSchema,
  benchmarks: z.array(z.string()).max(12).default(["equity", "sixty_forty", "dragon"]),
  start: month.optional(),
  end: month.optional()
});

/** Backtest a user-defined hypothetical portfolio beside chosen benchmarks over the same months and costs. */
export async function POST(request: Request) {
  const slow = limited(request, "backtest", 30);
  if (slow) return slow;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request.", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const b = parsed.data;
  const total = Object.values(b.weights).reduce((a, x) => a + (x ?? 0), 0);
  if (Math.abs(total - 100) > 0.01) return NextResponse.json({ error: `Weights must sum to 100 (they sum to ${total}).` }, { status: 400 });
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected" });
  const user: PortfolioSpec = {
    id: "user", label: "Your hypothetical portfolio", kind: "user", rule: "fixed", weights: b.weights as Record<string, number>, rebalance: b.rebalance,
    leverage: b.volTarget ? 1 : b.leverage, volTarget: b.volTarget, maxLeverage: b.maxLeverage
  };
  const known = referenceSpecs();
  const benchmarks = b.benchmarks.map((id) => known.find((k) => k.id === id)).filter((x): x is PortfolioSpec => !!x);
  try {
    return NextResponse.json(await runPortfolios(pool, [user, ...benchmarks], b.costs, toSleeveOptions(b.sleeves), { start: b.start, end: b.end }));
  } catch (err) {
    console.error("backtest failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
