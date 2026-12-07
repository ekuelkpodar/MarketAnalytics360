import { DatasetInfo, NaicsFit } from "./observedTypes";

export interface LinkageParty {
  code: string;
  title: string;
  /** Millions of dollars in the benchmark year. */
  value: number;
  /** Percent of the industry's purchased inputs (suppliers) or of the product's total use (customers). */
  share: number | null;
  /** Customers only: an industry, or a final user such as households or exports. */
  kind?: "industry" | "final";
}

export type LinkageMatch =
  | "equivalent" // one BEA industry is the same as the category
  | "sum" // several BEA industries add up to the category
  | "broader" // the closest BEA industry contains the category and more
  | "none";

export interface LinkageBlock {
  naicsCode: string;
  naicsTitle: string;
  fit: NaicsFit;
  match: LinkageMatch;
  beaIndustries: { code: string; title: string }[];
  /** Millions of dollars. Null when the match is "none". */
  output: number | null;
  intermediate: number | null;
  valueAdded: number | null;
  compensation: number | null;
  suppliers: LinkageParty[];
  customers: LinkageParty[];
  /** Total use of the industry's own product, by anyone. Null when BEA lists no product under these codes. */
  productUse: number | null;
}

export interface IndustryLinkages {
  status: "ok" | "unmapped" | "no_data" | "not_connected" | "error";
  year: number | null;
  dataset: DatasetInfo | null;
  blocks: LinkageBlock[];
}

/** Pick how a NAICS category is represented by BEA detail industries. Never uses a partial overlap. */
export function chooseMatch(links: { code: string; relation: string }[]): { match: LinkageMatch; codes: string[] } {
  const of = (relation: string) => links.filter((l) => l.relation === relation).map((l) => l.code);
  const equivalent = of("equivalent");
  if (equivalent.length) return { match: "equivalent", codes: equivalent.slice(0, 1) };
  const narrower = of("narrower");
  // Detail industries that sit wholly inside the category add up to it only when nothing else touches it.
  if (narrower.length && of("overlap").length === 0 && of("broader").length === 0) return { match: "sum", codes: narrower };
  const broader = of("broader");
  if (broader.length === 1) return { match: "broader", codes: broader };
  return { match: "none", codes: [] };
}

export const formatMillions = (millions: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumSignificantDigits: 3 }).format(millions * 1e6);
