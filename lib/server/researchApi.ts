import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_OPTIONS, Options } from "../research/regimes";
import { LONG_VOL_DEFAULTS, TREND_DEFAULTS } from "../research/sleeves";
import { DEFAULT_COSTS } from "../research/portfolio";
import { allowRequest } from "./rateLimit";
import { DEFAULT_SLEEVE_OPTIONS, SleeveOptions } from "./research";

/** Regime options from query parameters, each validated against a range. */
export function optionsFrom(params: URLSearchParams): Options | string {
  const num = (k: string, min: number, max: number, fallback: number) => {
    const v = params.get(k);
    if (v === null) return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
  };
  const o: Options = {
    horizon: num("horizon", 1, 24, DEFAULT_OPTIONS.horizon),
    band: num("band", 0, 2, DEFAULT_OPTIONS.band),
    publicationLag: num("lag", 0, 6, DEFAULT_OPTIONS.publicationLag),
    minHistory: DEFAULT_OPTIONS.minHistory
  };
  if (Object.values(o).some((x) => Number.isNaN(x))) return "horizon must be 1–24, band 0–2 and lag 0–6.";
  if (!Number.isInteger(o.horizon) || !Number.isInteger(o.publicationLag)) return "horizon and lag must be whole months.";
  return o;
}

export function limited(request: Request, bucket: string, perMinute: number): NextResponse | null {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  return allowRequest(`${bucket}:${ip}`, perMinute, 60_000) ? null : NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });
}

const sleeveId = z.enum(["equity", "treasury", "long_vol", "trend", "gold", "cash"]);
export const weightsSchema = z.partialRecord(sleeveId, z.number().min(0).max(100));

export const sleeveOptionsSchema = z.object({
  trend: z.enum(["aqr", "synthetic"]).default("aqr"),
  trendSignal: z.enum(["tsmom12", "ma10", "breakout12", "ensemble"]).default(TREND_DEFAULTS.signal),
  putMoneyness: z.number().min(0.8).max(1).default(LONG_VOL_DEFAULTS.moneyness),
  putNotional: z.number().min(0.1).max(3).default(LONG_VOL_DEFAULTS.notional),
  optionSpread: z.number().min(0).max(0.5).default(LONG_VOL_DEFAULTS.spread)
}).partial().default({});

export function toSleeveOptions(o: z.infer<typeof sleeveOptionsSchema>): SleeveOptions {
  return {
    trend: o.trend ?? DEFAULT_SLEEVE_OPTIONS.trend,
    trendOptions: { ...TREND_DEFAULTS, signal: o.trendSignal ?? TREND_DEFAULTS.signal },
    longVol: { ...LONG_VOL_DEFAULTS, moneyness: o.putMoneyness ?? LONG_VOL_DEFAULTS.moneyness, notional: o.putNotional ?? LONG_VOL_DEFAULTS.notional, spread: o.optionSpread ?? LONG_VOL_DEFAULTS.spread }
  };
}

export const costsSchema = z.object({
  tradingBps: z.number().min(0).max(500).default(DEFAULT_COSTS.tradingBps),
  financingSpreadBps: z.number().min(0).max(1000).default(DEFAULT_COSTS.financingSpreadBps)
}).default(DEFAULT_COSTS);

export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
