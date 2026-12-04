import localFont from "next/font/local";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "hoardr — 94 scanned · 3 worth your time",
  description: "free stuff you didn't know you absolutely needed."
};

const vt323 = localFont({
  src: "../../../../../packages/brand/assets/fonts/VT323-Regular.ttf",
  variable: "--font-hoardr-hit",
  display: "swap"
});

const geistMono = localFont({
  src: "../../../../../packages/brand/assets/fonts/GeistMono-Variable.ttf",
  variable: "--font-hoardr-mono",
  display: "swap"
});

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${vt323.variable} ${geistMono.variable}`}>{children}</div>;
}
