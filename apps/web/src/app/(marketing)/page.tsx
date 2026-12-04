"use client";

import { useState, type FormEvent } from "react";
import RaccoonMachineV2 from "../../components/machine/RaccoonMachineV2";
import "./marketing-v2.css";

// Public lane config — baked in at build time like EXPO_PUBLIC_* on mobile.
// Lane commands (scripts/lane/run.js) require it for start/build/deploy, so a
// missing value here means the dev server predates the env change: restart it.
const WEB_APP_URL = process.env.NEXT_PUBLIC_WEB_APP_URL;

function webAppUrl(): string {
  if (!WEB_APP_URL) {
    throw new Error(
      "NEXT_PUBLIC_WEB_APP_URL is not configured — restart the lane command (pnpm start:dev) so env values load."
    );
  }
  return WEB_APP_URL.replace(/\/+$/, "");
}

export default function LandingPage() {
  const [email, setEmail] = useState("");
  const [leaving, setLeaving] = useState(false);
  const appUrl = webAppUrl();

  const onJoin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLeaving(true);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- cross-origin handoff to the Expo web app; useRouter cannot navigate off-origin
    window.location.assign(
      `${appUrl}/sign-in?email=${encodeURIComponent(email)}&mode=sign-up`
    );
  };

  return (
    <main className="mkt2">
      <div className="mkt2-crane-rail" aria-hidden="true" />
      <div className="mkt2-crane" aria-hidden="true">
        <div className="mkt2-crane-wire" />
        <div className="mkt2-crane-car" />
      </div>
      <nav className="mkt2-nav">
        <span className="mkt2-wordmark">hoardr</span>
        <span className="mkt2-nav-right">
          <a className="mkt2-signin" href={`${appUrl}/sign-in`}>
            sign in →
          </a>
          <a className="mkt2-status" href="#waitlist">
            <i /> san francisco beta · waitlist open
          </a>
        </span>
      </nav>

      <header className="mkt2-hero">
        <h1 className="mkt2-headline">
          free stuff you didn&rsquo;t know you <em>absolutely needed.</em>
        </h1>
        <p className="mkt2-sub">
          a picky agent watches craigslist, freecycle &amp; curb alerts around the clock —
          and pings you <strong>only for the gems</strong>, with the verdict and the receipts.
        </p>

        <form className="mkt2-waitlist" id="waitlist" onSubmit={onJoin}>
          {leaving ? (
            <div className="mkt2-waitlist-shell" style={{ justifyContent: "center", padding: "12px 18px" }}>
              <span style={{ color: "var(--hoardr-color-ink)", fontWeight: 600, fontSize: 14.5 }}>
                opening the app to claim your spot…
              </span>
            </div>
          ) : (
            <div className="mkt2-waitlist-shell">
              <input
                className="mkt2-input"
                type="email"
                required
                placeholder="you@example.com"
                aria-label="email for the waitlist"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <button className="mkt2-btn" type="submit">
                join the waitlist
              </button>
            </div>
          )}
        </form>
        <p className="mkt2-reassure">
          beta scans san francisco · <a href="#waitlist">running your own agent? we speak mcp</a>
        </p>
      </header>

      <section className="mkt2-stage">
        <RaccoonMachineV2 />
      </section>
    </main>
  );
}
