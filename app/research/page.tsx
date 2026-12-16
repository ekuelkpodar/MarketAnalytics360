import type { Metadata } from "next";
import ResearchLibraryView from "../../components/research/ResearchLibraryView";

export const metadata: Metadata = {
  title: "Research library · MarketAnalytics360",
  description: "Regime taxonomy, detection methods, methodology documents, data sources and citations behind the regime and portfolio research tools."
};

export default function ResearchPage() {
  return <ResearchLibraryView />;
}
