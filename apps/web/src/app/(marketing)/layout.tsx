import localFont from "next/font/local";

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
