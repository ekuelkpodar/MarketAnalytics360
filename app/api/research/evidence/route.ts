import { NextResponse } from "next/server";
import registry from "../../../../data/registry/sources.json";
import { HISTORY, TAXONOMY } from "../../../../lib/research/regimes";
import { MAPPING } from "../../../../lib/research/industry";
import { DRAGON_REFERENCE } from "../../../../lib/research/sleeves";
import { HISTORY_DATASETS } from "../../../../lib/server/research";

/** The research library: sources behind the engines, citations behind the taxonomy and events. */
export function GET() {
  const datasets = registry.datasets.filter((d) => [...HISTORY_DATASETS, "bis-cpi", "bis-policy-rates", "oecd-industrial-production", "oecd-cli", "bis-credit", "ecb-ciss", "oecd-share-prices"].includes(d.id));
  const sources = registry.sources.filter((s) => datasets.some((d) => d.sourceId === s.id));
  const citations = [...new Set([...TAXONOMY.regimes.flatMap((r) => r.references), ...HISTORY.events.flatMap((e) => e.references), DRAGON_REFERENCE.source])].sort();
  return NextResponse.json({ sources, datasets, citations, taxonomyVersion: TAXONOMY.version, mappingVersion: MAPPING.taxonomyVersion, affiliation: "MarketAnalytics360 is not affiliated with Artemis Capital Management. The Dragon-inspired tools are independent implementations of published research ideas." });
}
