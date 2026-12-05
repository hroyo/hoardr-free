import Image from "next/image";
import Link from "next/link";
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

function AgentFirstActions({ appUrl }: { appUrl: string }) {
  return (
    <div className="mkt2-actionrow">
      <Link className="mkt2-action mkt2-action-agent" href="/agents">
        connect your agent
      </Link>
      <a className="mkt2-action mkt2-action-human" href={`${appUrl}/sign-in?mode=sign-up`}>
        create account
      </a>
    </div>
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
        <span className="mkt2-brand">
          <span className="mkt2-brand-mark" aria-hidden="true">
            <Image src="/mascot/raccoon-dangle-640.webp" alt="" width={495} height={445} priority />
          </span>
          <span className="mkt2-wordmark">hoardr</span>
        </span>
        <span className="mkt2-nav-right">
          <AgentFirstActions appUrl={appUrl} />
        </span>
      </nav>

      <header className="mkt2-hero">
        <h1 className="mkt2-headline">trade everything for <em>anything</em></h1>
        {/* tagline hidden for now — headline carries the pitch alone
        <p className="mkt2-tagline">
          free stuff you didn&rsquo;t know you absolutely needed.
        </p>
        */}
      </header>

      <section className="mkt2-stage" aria-label="Simulated demo of the Hoardr judge filtering free listings">
        <RaccoonMachineV2 />
      </section>

      <div className="mkt2-paper">
        <section className="mkt2-featurestory" id="receipt" aria-label="How Hoardr filters free stuff">
          <h2 className="mkt2-sectitle mkt2-exchangetitle">the exchange for a world where everything is free.</h2>
          <p className="mkt2-exchange-sub">free stuff you actually want, without digging through junk.</p>

          <div className="mkt2-demogrid">
            <article className="mkt2-demo">
              <div className="mkt2-demovisual mkt2-scanvisual" aria-hidden="true">
                <div className="mkt2-streammeta">
                  <span>live stream</span>
                  <b>94 scanned · 3 worth it</b>
                </div>
                <div className="mkt2-streamcards">
                  <span className="mkt2-streamcard">lamp</span>
                  <span className="mkt2-streamcard mkt2-streamjunk">broken chair</span>
                  <span className="mkt2-streamcard">crib</span>
                  <span className="mkt2-streamcard mkt2-streamgem">sofa <b>95</b></span>
                </div>
                <div className="mkt2-verdictrow">
                  <span>junk filtered</span>
                  <b>proof attached</b>
                </div>
              </div>
              <h3>the pile, scanned.</h3>
              <p>every free listing, filtered before it reaches you.</p>
            </article>

            <article className="mkt2-demo">
              <div className="mkt2-demovisual mkt2-alertvisual" aria-hidden="true">
                <div className="mkt2-alertcard">
                  <span className="mkt2-alertkicker">keeper · verified 40s ago</span>
                  <b>mid-century sofa</b>
                  <p>0.8 mi · comp $650 · fits your reading corner</p>
                  <div className="mkt2-alertactions">
                    <span className="mkt2-alertclaim">claim</span>
                    <span className="mkt2-alertpass">pass</span>
                  </div>
                </div>
                <div className="mkt2-strictchip">picky · 🐾🐾</div>
              </div>
              <h3>only the gems reach you.</h3>
              <p>freshness, fit, and proof in every alert.</p>
            </article>
          </div>
        </section>

        <section className="mkt2-play" id="play" aria-label="Ways to play Hoardr">
          <h2 className="mkt2-sectitle">ways to play.</h2>
          <div className="mkt2-playgrid">
            <article className="mkt2-playcard">
              <div className="mkt2-miniui" aria-hidden="true">
                <span className="mkt2-mini-label">today</span>
                <b>3 gems</b>
                <div className="mkt2-slotrow">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              <h3>daily drop</h3>
              <p>today’s best finds. zero scrolling.</p>
            </article>

            <article className="mkt2-playcard">
              <div className="mkt2-miniui" aria-hidden="true">
                <span className="mkt2-mini-label">standing want</span>
                <b>mid-century sofa</b>
                <div className="mkt2-minichips">
                  <span>within 5 mi</span>
                  <span>picky 🐾🐾</span>
                </div>
              </div>
              <h3>limit hoardrs</h3>
              <p>name it once. hoardr keeps watching.</p>
            </article>

            <article className="mkt2-playcard">
              <div className="mkt2-miniui" aria-hidden="true">
                <span className="mkt2-mini-label">move to sf</span>
                <div className="mkt2-minichecks">
                  <span><i />sofa</span>
                  <span><i />desk</span>
                  <span><i />lamp</span>
                </div>
              </div>
              <h3>projects</h3>
              <p>one mission. many wants. zero chaos.</p>
            </article>

            <article className="mkt2-playcard">
              <div className="mkt2-miniui" aria-hidden="true">
                <div className="mkt2-minibubbles">
                  <p>found a kayak you’ll love.</p>
                  <p>pickup saturday?</p>
                </div>
                <span className="mkt2-mini-agentfoot">agent coordinates</span>
              </div>
              <h3>personal agent</h3>
              <p>your agent handles the search, strangers, and pickup.</p>
            </article>
          </div>
        </section>
      </div>

      <section className="mkt2-quiet" id="agents" aria-label="Agent access and honest numbers">
        <p className="mkt2-quiet-line">
          running your own agent? <b>hoardr is agent-native</b> — rest exposes the v0 demand surface today;
          mcp auth is live, with native domain tools rolling out. <Link href="/agents">see agent access →</Link>
        </p>
        <p className="mkt2-quiet-nums">0 gems shipped so far. the raccoon is hungry.</p>
      </section>

      <section className="mkt2-final" aria-label="Get started with Hoardr">
        <h2 className="mkt2-final-line">the raccoon digs. <em>you keep the gems.</em></h2>
        <AgentFirstActions appUrl={appUrl} />
      </section>

      <footer className="mkt2-footer">
        <div className="mkt2-footer-mark" aria-hidden="true">hoardr</div>
        <nav className="mkt2-footer-links" aria-label="Footer">
          <a href={`${appUrl}/sign-in`}>sign in</a>
          <a href="#receipt">how it works</a>
          <a href="#play">ways to play</a>
          <Link href="/agents">agents</Link>
        </nav>
        <p className="mkt2-colophon">
          mascot: one real raccoon, hand-cut. type set by hand. the machine above is a simulation —
          the filter is real.
        </p>
      </footer>
    </main>
  );
}
