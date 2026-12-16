import {
  ArrowsRightLeftIcon, BeakerIcon, BookOpenIcon, BuildingOffice2Icon, ChartBarSquareIcon, CircleStackIcon, ClockIcon,
  CubeTransparentIcon, DocumentTextIcon, ExclamationTriangleIcon, GlobeAmericasIcon, HomeIcon, PresentationChartLineIcon,
  ScaleIcon, Squares2X2Icon
} from "@heroicons/react/24/outline";
import type { ComponentType, SVGProps } from "react";

export type NavItem = { href: string; label: string; description: string; icon: ComponentType<SVGProps<SVGSVGElement>>; keywords?: string };
export type NavGroup = { label: string; items: NavItem[] };

/** Every page in the app, grouped the way people use them. The sidebar and the search palette both read this. */
export const NAV: NavGroup[] = [
  {
    label: "Start",
    items: [
      { href: "/", label: "Home", description: "Start here, and the industry console", icon: HomeIcon, keywords: "industry console profile ai report" },
      { href: "/overview", label: "Global dashboard", description: "The world economy on one page", icon: ChartBarSquareIcon, keywords: "headline growth inflation policy rates" },
      { href: "/brief", label: "Written brief", description: "The same picture in plain sentences", icon: DocumentTextIcon, keywords: "summary text print" }
    ]
  },
  {
    label: "Economies",
    items: [
      { href: "/world", label: "World view", description: "Every country, every indicator, on a map", icon: GlobeAmericasIcon, keywords: "country map gdp compare" },
      { href: "/links", label: "Connections", description: "Trade and bank lending between countries", icon: ArrowsRightLeftIcon, keywords: "trade exports imports banks" },
      { href: "/risk", label: "Pressure points", description: "Rule-of-thumb checks, country by country", icon: ExclamationTriangleIcon, keywords: "risk vulnerabilities" },
      { href: "/scenarios", label: "What-if scenarios", description: "Fuel, demand and input-cost shocks", icon: BeakerIcon, keywords: "shock simulation oil" }
    ]
  },
  {
    label: "Regimes & markets",
    items: [
      { href: "/regimes", label: "Economic regimes", description: "Today's growth, inflation, policy and credit regime", icon: PresentationChartLineIcon, keywords: "stagflation goldilocks recession monetary" },
      { href: "/regimes/history", label: "Regime history", description: "A century of regimes, eras and events", icon: ClockIcon, keywords: "hawk serpent 1970s depression" },
      { href: "/industries/regimes", label: "Industries × regimes", description: "Which industries did well in which regimes", icon: BuildingOffice2Icon, keywords: "matrix heatmap resilience sectors" },
      { href: "/dragon", label: "Portfolio lab", description: "Dragon-inspired allocations, backtests, simulations", icon: ScaleIcon, keywords: "dragon backtest simulate 60/40 gold volatility trend" }
    ]
  },
  {
    label: "Reference",
    items: [
      { href: "/research", label: "Research library", description: "Regime definitions, methods and citations", icon: BookOpenIcon, keywords: "taxonomy methodology sources ask ai" },
      { href: "/data", label: "Data and coverage", description: "Where every figure comes from, and how fresh it is", icon: CircleStackIcon, keywords: "sources freshness api dictionary" },
      { href: "/os", label: "OS prototype", description: "Layout prototype for the wider product", icon: Squares2X2Icon, keywords: "prototype" }
    ]
  }
];

export const ALL_PAGES: NavItem[] = NAV.flatMap((g) => g.items);

/** The nav item a path belongs to: the longest matching prefix, so /regimes/history is not "Economic regimes". */
export function activeHref(pathname: string): string | null {
  const matches = ALL_PAGES.filter((p) => (p.href === "/" ? pathname === "/" : pathname === p.href || pathname.startsWith(`${p.href}/`)));
  return matches.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

export { CubeTransparentIcon as BrandIcon };
