import type { Metadata } from "next";
import Link from "next/link";
import "../marketing-v2.css";
import "./agents.css";
import { AgentConnectPanel } from "./agent-connect-panel";

export const metadata: Metadata = {
  title: "hoardr for agents — mcp + rest access",
  description: "Connect a delegated agent to Hoardr through MCP or REST. Declare wants, query judged supply, and inspect receipt-backed matches."
};

function requiredPublicUrl(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(`${key} is not configured — restart the lane command (pnpm start:dev) so env values load.`);
  }
  return value.replace(/\/+$/, "");
}

export default function AgentsPage() {
  const apiBaseUrl = requiredPublicUrl(
    process.env.EXPO_PUBLIC_API_BASE_URL ?? process.env.API_BASE_URL,
    "EXPO_PUBLIC_API_BASE_URL"
  );
  const appUrl = requiredPublicUrl(process.env.NEXT_PUBLIC_WEB_APP_URL, "NEXT_PUBLIC_WEB_APP_URL");
  const mcpUrl = `${apiBaseUrl}/mcp`;
  const openapiUrl = `${apiBaseUrl}/openapi.json`;
  const oauthMetadataUrl = `${apiBaseUrl}/.well-known/oauth-protected-resource`;

  return (
    <main className="mkt2 agt">
      <nav className="mkt2-nav">
        <Link className="mkt2-wordmark" href="/">hoardr</Link>
        <span className="mkt2-nav-right">
          <a className="mkt2-signin" href={`${appUrl}/sign-in`}>
            sign in →
          </a>
          <a className="mkt2-status" href="#connect">
            <i /> mcp + rest · dev beta
          </a>
        </span>
      </nav>

      <header className="agt-hero">
        <p className="agt-eyebrow">agent-native access</p>
        <h1>let your agent do the digging.</h1>
        <p className="agt-sub">
          connect claude, chatgpt, or your own runtime to hoardr. your agent can declare
          standing wants, query judged supply, and bring back receipt-backed matches.
          physical pickup still gets your explicit approval.
        </p>
        <div className="mkt2-actionrow agt-heroactions">
          <a className="mkt2-action mkt2-action-agent" href="#connect">
            connect your agent
          </a>
          <a className="mkt2-action mkt2-action-human" href={`${appUrl}/sign-in?mode=sign-up`}>
            create account
          </a>
        </div>
      </header>

      <section className="agt-connect" id="connect" aria-label="Connect an agent">
        <AgentConnectPanel
          apiBaseUrl={apiBaseUrl}
          mcpUrl={mcpUrl}
          openapiUrl={openapiUrl}
          oauthMetadataUrl={oauthMetadataUrl}
          demoKey={process.env.NEXT_PUBLIC_DEMO_MCP_KEY}
        />

        <aside className="agt-authcard" aria-label="Authority boundary">
          <span className="agt-cardkicker">authority boundary</span>
          <h2>delegated, not unsupervised.</h2>
          <ol>
            <li><b>connect</b> your agent through oauth/pkce.</li>
            <li><b>scope</b> what it may read or declare.</li>
            <li><b>inspect</b> every match with evidence.</li>
            <li><b>approve</b> physical pickup as a human.</li>
          </ol>
        </aside>
      </section>

      <section className="agt-capabilities" aria-label="Agent capabilities">
        <article>
          <span>rest · live</span>
          <h2>declare standing wants</h2>
          <p><code>POST /v1/demand/commands/declare-want</code></p>
        </article>
        <article>
          <span>rest · live</span>
          <h2>query judged supply</h2>
          <p><code>GET /v1/demand/search-judged-supply</code></p>
        </article>
        <article>
          <span>rest · live</span>
          <h2>read matches + receipts</h2>
          <p><code>GET /v1/demand/matches</code></p>
        </article>
        <article>
          <span>mcp · live</span>
          <h2>native tools</h2>
          <p>search_free_stuff and get_scan_stats are live now — want, receipt, and claim tools next.</p>
        </article>
      </section>

      <section className="agt-note" aria-label="Agent access status">
        <p>
          honest status: mcp search + scan stats are live with a publishable read-only demo key —
          paste the block into your agent and it works in one shot. write access (declaring wants,
          claiming) rides per-user oauth, which is the next milestone.
        </p>
      </section>
    </main>
  );
}
