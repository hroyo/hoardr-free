import type { Metadata } from "next";
import localFont from "next/font/local";
import { brandCssCustomProperties } from "@hoardr/brand";
import "./globals.css";

const onest = localFont({
  src: "../../../../packages/brand/assets/fonts/Onest-Variable.ttf",
  variable: "--font-hoardr-sans",
  display: "swap"
});

export const metadata: Metadata = {
  title: "Hoardr",
  description: "Wave 0 web shell for the Hoardr free-stuff exchange."
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className={onest.variable}>
        <style dangerouslySetInnerHTML={{ __html: brandCssCustomProperties }} />
        {children}
      </body>
    </html>
  );
}
