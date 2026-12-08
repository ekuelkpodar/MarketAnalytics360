import type { Metadata } from "next";
import OverviewView from "../../components/OverviewView";

export const metadata: Metadata = {
  title: "Global dashboard · MarketAnalytics360",
  description: "The state of the world economy on one page: headline numbers, breadth, regions and every economy against its own past."
};

export default function OverviewPage() {
  return <OverviewView />;
}
