import type { Metadata } from "next";
import RegimesView from "../../components/research/RegimesView";

export const metadata: Metadata = {
  title: "Economic and financial regimes · MarketAnalytics360",
  description: "Rule-based growth-inflation, monetary, credit, volatility and secular regime calls by country, with their inputs and thresholds."
};

export default function RegimesPage() {
  return <RegimesView />;
}
