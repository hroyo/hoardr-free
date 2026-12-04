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

function WaitlistForm({ id, label }: { id?: string; label: string }) {
  const [email, setEmail] = useState("");
  const [leaving, setLeaving] = useState(false);

  const onJoin = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLeaving(true);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- cross-origin handoff to the Expo web app; useRouter cannot navigate off-origin
    window.location.assign(
      `${webAppUrl()}/sign-in?email=${encodeURIComponent(email)}&mode=sign-up`
    );
  };

  return (
    <form className="mkt2-waitlist" {...(id ? { id } : {})} onSubmit={onJoin}>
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
            autoComplete="email"
            placeholder="you@example.com"
            aria-label={label}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="mkt2-btn" type="submit">
            join the waitlist
          </button>
        </div>
      )}
    </form>
  );
}

export default function LandingPage() {
  const appUrl = webAppUrl();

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

        <WaitlistForm id="waitlist" label="email for the waitlist" />
        <p className="mkt2-reassure">
          beta scans san francisco · <a href="#agents">running your own agent? we speak mcp</a>
        </p>
      </header>

      <section className="mkt2-stage" aria-label="Simulated demo of the Hoardr judge filtering free listings">
        <RaccoonMachineV2 />
        <span className="mkt2-simtag">simulated demo — the real one judges your city</span>
      </section>

      <div className="mkt2-paper">
        <section className="mkt2-problem" aria-label="The problem with free stuff">
          <p className="mkt2-problem-line">
            free stuff is <em>everywhere.</em>
          </p>
          <p className="mkt2-problem-line">
            most of it is <em>junk.</em>
          </p>
          <p className="mkt2-problem-line">
            the gems are gone in <em>20 minutes.</em>
          </p>
        </section>

        <section className="mkt2-receiptsec" id="receipt" aria-label="Anatomy of a keeper alert">
          <h2 className="mkt2-sectitle">every alert arrives with the receipts.</h2>
          <div className="mkt2-receiptgrid">
            <div className="mkt2-bigreceipt">
              {/* eslint-disable-next-line @next/next/no-img-element -- mascot cutout, decorative collage pose */}
              <img className="mkt2-receipt-raccoon" src="/mascot/raccoon-dangle-640.webp" alt="" aria-hidden="true" />
              <div className="mkt2-br-head">keeper receipt — worth it</div>
              <div className="mkt2-br-title">mid-century floor lamp</div>
              <div className="mkt2-br-row"><span>neighborhood</span><b>hayes valley</b></div>
              <div className="mkt2-br-row"><span>posted</span><b>6 min ago</b></div>
              <div className="mkt2-br-row mkt2-br-hi"><span>freshness</span><b>verified still there 40s ago</b></div>
              <div className="mkt2-br-row"><span>est. value</span><b>$120 comp · free</b></div>
              <div className="mkt2-br-reason">
                &ldquo;solid wood, working, comp value ~$120. you wanted warm lighting
                for the nursery corner.&rdquo;
              </div>
              <div className="mkt2-br-actions">
                <span className="mkt2-br-claim">claim it</span>
                <span className="mkt2-br-pass">pass</span>
              </div>
              <div className="mkt2-br-foot">example alert — every verdict is auditable</div>
            </div>
            <ul className="mkt2-callouts">
              <li>
                <b>&ldquo;verified still there 40s ago&rdquo;</b>
                re-checked before we bug you. stale supply is a bug, not a caveat.
              </li>
              <li>
                <b>the reason line</b>
                every verdict explains itself — the evidence, the comp, why it&rsquo;s
                worth <i>your</i> time specifically.
              </li>
              <li>
                <b>pass teaches the judge</b>
                every pass makes it pickier in the right direction. never the same couch twice.
              </li>
            </ul>
          </div>
        </section>

        <section className="mkt2-tiers" id="tiers" aria-label="Strictness tiers">
          <h2 className="mkt2-sectitle">you control how picky.</h2>
          <div className="mkt2-tiergrid">
            <div className="mkt2-tier">
              <div className="mkt2-tier-paws" aria-label="one paw out of three">🐾</div>
              <div className="mkt2-tier-name">chill</div>
              <p>sure, why not. send the good stuff.</p>
            </div>
            <div className="mkt2-tier mkt2-tier-on">
              <div className="mkt2-tier-paws" aria-label="two paws out of three">🐾🐾</div>
              <div className="mkt2-tier-name">picky</div>
              <p>the default. judgmental, fair.</p>
            </div>
            <div className="mkt2-tier">
              <div className="mkt2-tier-paws" aria-label="three paws out of three">🐾🐾🐾</div>
              <div className="mkt2-tier-name">full raccoon</div>
              <p>maximum scrutiny. blesses maybe three things a week.</p>
            </div>
          </div>
          <p className="mkt2-tiercap">change it any time. the raccoon doesn&rsquo;t judge you — only the stuff.</p>
        </section>
      </div>

      <section className="mkt2-quiet" id="agents" aria-label="Agent access and honest numbers">
        <p className="mkt2-quiet-line">
          running your own agent? <b>hoardr speaks mcp</b> — declare wants, query judged supply, claim within caps.
        </p>
        <p className="mkt2-quiet-nums">0 gems shipped so far. the raccoon is hungry.</p>
      </section>

      <section className="mkt2-final" aria-label="Join the waitlist">
        <h2 className="mkt2-final-line">the raccoon digs. <em>you keep the gems.</em></h2>
        <WaitlistForm label="email for the waitlist, bottom of page" />
      </section>

      <footer className="mkt2-footer">
        <div className="mkt2-footer-mark" aria-hidden="true">hoardr</div>
        <nav className="mkt2-footer-links" aria-label="Footer">
          <a href={`${appUrl}/sign-in`}>sign in</a>
          <a href="#receipt">the receipts</a>
          <a href="#tiers">strictness</a>
          <a href="#agents">agents</a>
        </nav>
        <p className="mkt2-colophon">
          mascot: one real raccoon, hand-cut. type set by hand. the machine above is a simulation —
          the filter is real.
        </p>
      </footer>
    </main>
  );
}
