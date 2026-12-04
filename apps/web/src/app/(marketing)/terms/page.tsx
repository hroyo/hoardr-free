import type { Metadata } from "next";
import Link from "next/link";
import "../marketing-v2.css";
import "../privacy/privacy.css";

export const metadata: Metadata = {
  title: "hoardr — terms of service",
  description: "The terms for using Hoardr during beta."
};

export default function TermsPage() {
  return (
    <main className="priv">
      <nav className="mkt2-nav priv-nav">
        <Link className="mkt2-wordmark" href="/">
          hoardr
        </Link>
      </nav>

      <article className="priv-body">
        <h1>Terms of service</h1>
        <p className="priv-meta">Effective 2026-12-04 · applies to hoardr.free and its subdomains</p>

        <h2>What Hoardr is</h2>
        <p>
          Hoardr is a beta service that scans free-stuff listings, filters them, and connects
          recipients with givers. Hoardr is a venue and a filter — we are not a party to any
          exchange, and no item passes through our hands.
        </p>

        <h2>Your account</h2>
        <ul>
          <li>You must provide accurate account information and keep your credentials secure.</li>
          <li>You are responsible for everything that happens under your account, including actions taken by agents you connect.</li>
          <li>We may suspend or terminate accounts for abuse, fraud, or violation of these terms.</li>
        </ul>

        <h2>Items and exchanges</h2>
        <ul>
          <li>
            <strong>Items are offered as-is.</strong> Hoardr does not inspect, warrant, or guarantee
            any item — its condition, safety, legality, or fitness for any purpose. Our verification
            signals (receipts, freshness checks, judge scores) are best-effort information, not guarantees.
          </li>
          <li>
            <strong>The exchange is between you and the other party.</strong> Any dispute about an
            item — condition, availability, or the handoff itself — is between giver and recipient.
          </li>
          <li>
            <strong>Physical pickup is your responsibility.</strong> Use common sense: meet in safe
            places, bring help for heavy items, and follow local laws. Hoardr is not liable for
            anything that happens during pickup or transport.
          </li>
          <li>You may not list items that are illegal, dangerous, recalled, or not actually free.</li>
        </ul>

        <h2>Acceptable use</h2>
        <ul>
          <li>No scraping, reselling access, or interfering with the service.</li>
          <li>No harassment, spam, or misrepresentation toward other users.</li>
          <li>Agents you connect must respect the same rules — their actions count as yours.</li>
        </ul>

        <h2>Beta service</h2>
        <p>
          Hoardr is provided <strong>as-is and as-available</strong> during beta, without warranties
          of any kind. Features may change or break; the service may be interrupted or discontinued.
          To the maximum extent permitted by law, Hoardr and its operators are not liable for any
          indirect, incidental, or consequential damages, nor for the actions of other users.
        </p>

        <h2>Changes</h2>
        <p>
          We may update these terms as the product matures. Material changes will be posted on this
          page before they take effect; continued use after that means acceptance.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about these terms:{" "}
          <a href="mailto:hadrien@tellittogether.com">hadrien@tellittogether.com</a>
        </p>
      </article>
    </main>
  );
}
