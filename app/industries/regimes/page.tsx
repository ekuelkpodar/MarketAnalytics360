import type { Metadata } from "next";
import IndustryRegimesView from "../../../components/research/IndustryRegimesView";

export const metadata: Metadata = {
  title: "Industries across regimes · MarketAnalytics360",
  description: "Industry-by-regime return matrix for 93 industries with false-discovery control, factor sensitivities and resilience rankings."
};

export default function IndustryRegimesPage() {
  return <IndustryRegimesView />;
}
