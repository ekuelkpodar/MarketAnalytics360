import type { Metadata } from "next";
import "./globals.css";
import { Inter, Space_Grotesk } from "next/font/google";
import AppShell from "../components/shell/AppShell";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk", display: "swap" });

export const metadata: Metadata = {
  title: "MarketAnalytics360",
  description: "The world economy, industries and market regimes in one place, with every figure labeled by where it comes from."
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={`min-h-screen bg-slate-50 font-sans text-slate-900 antialiased ${inter.variable} ${grotesk.variable}`}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
