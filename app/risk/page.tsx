import type { Metadata } from "next";
import RiskView from "../../components/RiskView";

export const metadata: Metadata = {
  title: "Pressure points by country · MarketAnalytics360",
  description: "Eight rule-of-thumb checks on external, fiscal and debt figures for every economy, side by side."
};

export default function RiskPage() {
  return <RiskView />;
}
