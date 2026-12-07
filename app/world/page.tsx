import type { Metadata } from "next";
import WorldView from "../../components/world/WorldView";

export const metadata: Metadata = {
  title: "World view · MarketAnalytics360",
  description: "Country-level growth, prices, rates, trade and commodity prices from official publishers."
};

export default function WorldPage() {
  return <WorldView />;
}
