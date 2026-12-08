import type { Metadata } from "next";
import BriefView from "../../components/BriefView";

export const metadata: Metadata = {
  title: "World economy brief · MarketAnalytics360",
  description: "The state of the world economy in plain sentences, assembled by fixed rules from published figures."
};

export default function BriefPage() {
  return <BriefView />;
}
