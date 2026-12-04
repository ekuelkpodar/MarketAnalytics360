import { z } from "zod";

const level = z.enum(["Low", "Medium", "High"]);

export const industrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  description: z.string(),
  businessModels: z.array(z.string()),
  revenueDrivers: z.array(z.string()),
  costDrivers: z.array(z.string()),
  valueChain: z.array(z.object({ stage: z.string(), description: z.string(), marginProfile: level })),
  segments: z.array(z.string())
});

export const demographicsSchema = z.object({
  industryId: z.string(),
  customerSegments: z.array(
    z.object({ name: z.string(), type: z.enum(["B2C", "B2B", "Government"]), share: z.number().min(0).max(100) })
  ),
  regions: z.array(z.object({ name: z.string(), importance: level })),
  incomeBrackets: z.array(z.string()).optional(),
  ageGroups: z.array(z.string()).optional(),
  urbanVsRural: z.object({ urban: z.number(), rural: z.number() }).optional(),
  notes: z.string().optional()
});

export const macroSchema = z.object({
  industryId: z.string(),
  political: z.array(z.string()),
  economic: z.array(z.string()),
  social: z.array(z.string()),
  technological: z.array(z.string()),
  environmental: z.array(z.string()),
  legal: z.array(z.string()),
  macroRisks: z.array(z.object({ name: z.string(), severity: z.number().min(0).max(10), notes: z.string().optional() }))
});

const indicatorSchema = z.object({
  name: z.string(),
  description: z.string(),
  rationale: z.string(),
  proxy: z.string().optional(),
  category: z.enum(["Demand", "Supply", "Financial", "Sentiment", "Political"])
});

export const indicatorSetSchema = z.object({
  industryId: z.string(),
  leadingIndicators: z.array(indicatorSchema),
  laggingIndicators: z.array(indicatorSchema)
});

export const riskProfileSchema = z.object({
  industryId: z.string(),
  risks: z.array(z.object({ item: z.string(), impact: level })),
  opportunities: z.array(z.string()),
  structuralTrends: z.array(z.string()),
  competitiveIntensity: z.object({ level, notes: z.string().optional() })
});

export const trendSchema = z.object({
  name: z.string(),
  description: z.string(),
  likelihood: z.number(),
  impact: z.number(),
  horizon: z.enum(["Short", "Medium", "Long"]),
  implication: z.string()
});

export const scenarioSchema = z.object({
  name: z.string(),
  narrative: z.string(),
  direction: z.string(),
  amplifiedRisks: z.array(z.string()),
  opportunities: z.array(z.string()),
  recommendations: z.array(z.string()),
  kpis: z.array(z.string())
});

export const valueChainMapSchema = z.object({
  industryId: z.string(),
  nodes: z.array(z.object({ id: z.string(), label: z.string(), stage: z.string(), margin: z.string() })),
  edges: z.array(z.object({ from: z.string(), to: z.string(), constraint: z.string().optional() }))
});

export const playerProfileSchema = z.object({
  industryId: z.string(),
  players: z.array(z.object({ name: z.string(), category: z.string(), position: z.string(), advantage: z.string() }))
});

/** Parse a dataset or throw an error that names the file and the first bad fields. */
export function parseDataset<T>(name: string, schema: z.ZodType<T>, raw: unknown): T[] {
  const result = z.array(schema).safeParse(raw);
  if (!result.success) {
    const detail = result.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid dataset data/${name}.json — ${detail}`);
  }
  return result.data;
}
