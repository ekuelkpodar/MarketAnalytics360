import type { Metadata } from "next";
import DragonView from "../../components/research/DragonView";

export const metadata: Metadata = {
  title: "Dragon-inspired portfolio lab · MarketAnalytics360",
  description: "Research tool for multi-regime portfolios: reference weights, sleeve methods, benchmarks over the same months and costs, custom backtests and long-horizon simulation."
};

export default function DragonPage() {
  return <DragonView />;
}
