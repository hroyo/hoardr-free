import { colorTokens, spacingTokens, typeScaleTokens } from "@hoardr/brand";

export default function Home() {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: colorTokens.background, color: colorTokens.ink, fontFamily: "var(--font-hoardr-sans), system-ui, sans-serif" }}>
      <section style={{ textAlign: "center", padding: spacingTokens[6] }}>
        <h1 style={{ color: colorTokens.freeGreen, fontSize: typeScaleTokens.display.size, lineHeight: 1, margin: 0 }}>hoardr</h1>
        <p style={{ color: colorTokens.inkMuted, fontSize: typeScaleTokens.body.size }}>
          Wave 0 web shell. Product surfaces arrive in Wave 1.
        </p>
      </section>
    </main>
  );
}
