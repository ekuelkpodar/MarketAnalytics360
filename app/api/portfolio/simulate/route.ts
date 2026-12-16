import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "../../../../lib/server/db";
import { runSimulation } from "../../../../lib/server/research";
import { limited, sleeveOptionsSchema, toSleeveOptions, weightsSchema } from "../../../../lib/server/researchApi";
import { SIM_LIMITS } from "../../../../lib/research/simulate";

export const dynamic = "force-dynamic";

const body = z.object({
  weights: weightsSchema,
  years: z.number().int().min(1).max(SIM_LIMITS.maxYears).default(30),
  paths: z.number().int().min(10).max(SIM_LIMITS.maxPaths).default(1000),
  method: z.enum(["block", "regime", "student_t"]).default("block"),
  blockMonths: z.number().int().min(1).max(120).default(12),
  seed: z.number().int().min(0).max(2 ** 31).default(1),
  withdrawalPct: z.number().min(0).max(50).default(0),
  contributionPct: z.number().min(0).max(50).default(0),
  costBps: z.number().min(0).max(500).default(20),
  sleeves: sleeveOptionsSchema
});

/** Long-horizon resilience simulation of a fixed-weight portfolio. Bounded in size; reproducible by seed. */
export async function POST(request: Request) {
  const slow = limited(request, "simulate", 10);
  if (slow) return slow;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const parsed = body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request.", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) }, { status: 400 });
  const { sleeves, ...cfg } = parsed.data;
  const pool = getPool();
  if (!pool) return NextResponse.json({ status: "not_connected" });
  try {
    const r = await runSimulation(pool, { ...cfg, weights: cfg.weights as Record<string, number> }, toSleeveOptions(sleeves));
    return "error" in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r);
  } catch (err) {
    console.error("simulation failed", err);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
