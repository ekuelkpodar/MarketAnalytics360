import type { Metadata } from "next";
import RegimeHistoryView from "../../../components/research/RegimeHistoryView";

export const metadata: Metadata = {
  title: "U.S. regime history · MarketAnalytics360",
  description: "Monthly U.S. regime calls since 1920 beside published secular periods and dated historical events, with asset and industry returns by period."
};

export default function RegimeHistoryPage() {
  return <RegimeHistoryView />;
}
