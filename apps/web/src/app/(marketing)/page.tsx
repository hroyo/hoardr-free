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
            <div className="mkt2-alertphone mkt2-iosui">
              {/* eslint-disable-next-line @next/next/no-img-element -- mascot cutout, decorative collage pose */}
              <img className="mkt2-receipt-raccoon" src="/mascot/raccoon-dangle-640.webp" alt="" aria-hidden="true" />
              <div className="mkt2-aph-status" aria-hidden="true">
                <span>6:28</span>
                <span className="mkt2-aph-icons"><i /><i /><i /></span>
              </div>
              <div className="mkt2-aph-topbar">
                <span className="mkt2-aph-wordmark">hoardr</span>
                <span className="mkt2-aph-count mkt2-liquid">94 scanned · 3 worth it</span>
              </div>
              <div className="mkt2-keepercard">
                <div className="mkt2-keeper-media">
                  <img src="/listings/belt/hUjxbxvW9gbSRPbLAMSz6S.jpg" alt="" width="420" height="315" loading="lazy" />
                  <span className="mkt2-freebadge mkt2-liquid mkt2-liquid-clear">free</span>
                  <span className="mkt2-scorebadge mkt2-liquid mkt2-liquid-green">95</span>
                </div>
                <div className="mkt2-keeper-body">
                  <div className="mkt2-keeper-kicker">keeper · worth it</div>
                  <div className="mkt2-keeper-title">mid-century tufted sofa</div>
                  <div className="mkt2-keeper-meta"><span>0.8 mi</span><span>verified 40s ago</span></div>
                  <p className="mkt2-keeper-reason">
                    clean lines, no stains, real tweed. comp value ~$650. you wanted
                    a reading corner that feels permanent.
                  </p>
                  <div className="mkt2-keeper-actions">
                    <span className="mkt2-br-claim mkt2-liquid mkt2-liquid-green">claim it</span>
                    <span className="mkt2-br-pass mkt2-liquid">pass</span>
                  </div>
                </div>
              </div>
              <div className="mkt2-aph-receiptrows" role="group" aria-label="Receipt facts">
                <div><span>neighborhood</span><b>hayes valley</b></div>
                <div><span>posted</span><b>6 min ago</b></div>
                <div><span>freshness</span><b className="mkt2-fresh">verified still there</b></div>
                <div><span>est. value</span><b>$650 comp · free</b></div>
              </div>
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
          <div className="mkt2-tiershell mkt2-iosui">
            <div className="mkt2-tiertop" aria-hidden="true">
              <span>strictness</span>
              <b>picky</b>
            </div>
            <div className="mkt2-tiergrid">
              <div className="mkt2-tier mkt2-liquid">
                <div className="mkt2-tiercheck" aria-hidden="true" />
                <div className="mkt2-tier-paws" aria-label="one paw out of three">🐾</div>
                <div className="mkt2-tier-name">chill</div>
                <p>send the decent stuff. i contain multitudes.</p>
              </div>
              <div className="mkt2-tier mkt2-tier-on mkt2-liquid">
                <div className="mkt2-tiercheck" aria-hidden="true">✓</div>
                <div className="mkt2-tier-paws" aria-label="two paws out of three">🐾🐾</div>
                <div className="mkt2-tier-name">picky</div>
                <p>free is good. good is better.</p>
              </div>
              <div className="mkt2-tier mkt2-liquid">
                <div className="mkt2-tiercheck" aria-hidden="true" />
                <div className="mkt2-tier-paws" aria-label="three paws out of three">🐾🐾🐾</div>
                <div className="mkt2-tier-name">full raccoon</div>
                <p>i&rsquo;d rather have nothing than almost anything.</p>
              </div>
            </div>
          </div>
          <p className="mkt2-tiercap">change it any time. the raccoon doesn&rsquo;t judge you — only the stuff.</p>
        </section>

        <section className="mkt2-proof" aria-label="Product proof">
          <h2 className="mkt2-sectitle">a filter, not another feed.</h2>
          <div className="mkt2-proofgrid">
            <article className="mkt2-proofcard">
              <div className="mkt2-proofvisual mkt2-proofnotify mkt2-iosui" aria-hidden="true">
                <div className="mkt2-locktime">6:28</div>
                <div className="mkt2-lockdate">friday, december 4</div>
                <div className="mkt2-locknotice mkt2-liquid">
                  <span className="mkt2-lockapp">hoardr · now</span>
                  <b>verified before it pinged you</b>
                  <p>still there 40s ago · 0.8 mi · comp $650</p>
                </div>
              </div>
              <h3>verified before it pings you</h3>
              <p>re-checked moments before the alert. no dead links, no already-gone.</p>
            </article>

            <article className="mkt2-proofcard">
              <div className="mkt2-proofvisual mkt2-proofdupes mkt2-iosui" aria-hidden="true">
                <div className="mkt2-dupestack">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="mkt2-dupearrow">→</div>
                <div className="mkt2-dupekeeper"><b>1 keeper</b><span>3 duplicate posts collapsed</span></div>
              </div>
              <h3>never the same couch twice</h3>
              <p>duplicates across every feed collapse into one listing.</p>
            </article>

            <article className="mkt2-proofcard">
              <div className="mkt2-proofvisual mkt2-proofdigital mkt2-iosui" aria-hidden="true">
                <div className="mkt2-digitalcard">
                  <span>digital loot</span>
                  <b>$25 compute credit</b>
                  <p>redeemed instantly · no pickup</p>
                </div>
                <div className="mkt2-digitalcheck">✓</div>
              </div>
              <h3>digital loot, instant</h3>
              <p>promo credits, compute grants, coupons — no pickup required.</p>
            </article>

            <article className="mkt2-proofcard">
              <div className="mkt2-proofvisual mkt2-proofaudit mkt2-iosui" aria-hidden="true">
                <div><span>photos</span><b>sufficient</b></div>
                <div><span>condition</span><b>good</b></div>
                <div><span>veto flags</span><b>none</b></div>
                <div><span>outcome</span><b className="mkt2-auditgem">keeper</b></div>
              </div>
              <h3>receipts for everything</h3>
              <p>every verdict: the evidence, the reasoning, the outcome.</p>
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
          <a href="#receipt">the receipts</a>
          <a href="#tiers">strictness</a>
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
