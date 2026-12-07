import type { Metadata } from "next";
import DataView from "../../components/DataView";

export const metadata: Metadata = {
  title: "Data and coverage · MarketAnalytics360",
  description: "Indicator dictionary, dataset freshness, coverage by country and the read-only data addresses."
};

export default function DataPage() {
  return <DataView />;
}
