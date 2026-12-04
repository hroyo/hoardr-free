import type { Metadata } from "next";
import Link from "next/link";
import "../marketing-v2.css";
import "./privacy.css";

export const metadata: Metadata = {
  title: "hoardr — privacy policy",
  description: "What Hoardr collects, why, and how to reach us about your data."
};

export default function PrivacyPage() {
  return (
    <main className="priv">
      <nav className="mkt2-nav priv-nav">
        <Link className="mkt2-wordmark" href="/">
          hoardr
        </Link>
      </nav>

      <article className="priv-body">
        <h1>Privacy policy</h1>
        <p className="priv-meta">Effective 2026-12-04 · applies to hoardr.free and its subdomains</p>

        <h2>The short version</h2>
        <p>
          Hoardr is an exchange for free stuff, currently in development beta. We collect the minimum
          needed to run the service: your account details, the wants you declare, and basic usage data.
          We do not sell your personal data. You can ask us to delete everything at any time.
        </p>

        <h2>What we collect</h2>
        <ul>
          <li>
            <strong>Account information.</strong> When you sign up — with email or with Google —
            we store your email address, name, and (for Google sign-in) the profile information
            Google shares with us, such as your avatar.
          </li>
          <li>
            <strong>Wants and preferences.</strong> The items, places, and filters you or your agent
            declare so Hoardr can match you with free stuff.
          </li>
          <li>
            <strong>Activity.</strong> Claims, approvals, posts, and similar actions you take, so the
            exchange can function and decisions stay auditable.
          </li>
          <li>
            <strong>Basic technical data.</strong> IP addresses, device and browser information, and
            request logs collected automatically by our hosting providers for security and debugging.
          </li>
        </ul>

        <h2>What we use it for</h2>
        <ul>
          <li>Operating the exchange: matching, alerts, claims, and receipts.</li>
          <li>Keeping the service secure and preventing abuse.</li>
          <li>Debugging and improving the product during beta.</li>
        </ul>

        <h2>What we never do</h2>
        <ul>
          <li>Sell your personal data.</li>
          <li>Share raw contact details of givers or recipients in public pages or API responses.</li>
        </ul>

        <h2>Cookies and sessions</h2>
        <p>
          We use cookies and similar tokens strictly to keep you signed in. No advertising or
          cross-site tracking cookies.
        </p>

        <h2>Service providers</h2>
        <p>We run Hoardr on a small set of infrastructure providers, each processing data only as needed to host the service:</p>
        <ul>
          <li>Google — sign-in with Google</li>
          <li>Vercel — web and API hosting</li>
          <li>Neon — database</li>
          <li>Cloudflare — object storage</li>
          <li>Expo — mobile app builds and hosting</li>
        </ul>

        <h2>Retention and deletion</h2>
        <p>
          We keep your data while your account exists. Email{" "}
          <a href="mailto:hadrien@tellittogether.com">hadrien@tellittogether.com</a> to export or
          delete your account and associated data; deletion requests are honored within 30 days.
        </p>

        <h2>Beta caveat</h2>
        <p>
          Hoardr is in active development. Features, data models, and this policy will change as the
          product matures; material changes will be posted on this page before they take effect.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about privacy:{" "}
          <a href="mailto:hadrien@tellittogether.com">hadrien@tellittogether.com</a>
        </p>
      </article>
    </main>
  );
}
