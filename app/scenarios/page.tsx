import type { Metadata } from "next";
import ScenariosView from "../../components/ScenariosView";

export const metadata: Metadata = {
  title: "What-if scenarios · MarketAnalytics360",
  description: "Hypothetical shocks pushed through observed trade and input-output figures, with every assumption stated."
};

export default function ScenariosPage() {
  return <ScenariosView />;
}
