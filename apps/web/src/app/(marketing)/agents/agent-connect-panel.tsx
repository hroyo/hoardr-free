"use client";

import { useState } from "react";

function CopyButton({ value, label, copiedLabel }: { value: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button className="agt-copy" type="button" onClick={copy}>
      {copied ? copiedLabel : label}
    </button>
  );
}

export function AgentConnectPanel({
  apiBaseUrl,
  mcpUrl,
  openapiUrl,
  oauthMetadataUrl,
  demoKey
}: {
  apiBaseUrl: string;
  mcpUrl: string;
  openapiUrl: string;
  oauthMetadataUrl: string;
  demoKey?: string | undefined;
}) {
  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        hoardr: {
          url: mcpUrl,
          ...(demoKey ? { headers: { "x-hoardr-api-key": demoKey } } : {})
        }
      }
    },
    null,
    2
  );
  const claudeCommand = demoKey
    ? `claude mcp add --transport http hoardr ${mcpUrl} --header "x-hoardr-api-key: ${demoKey}"`
    : `claude mcp add --transport http hoardr ${mcpUrl}`;
  const pitchBlock = demoKey
    ? `Connect to the Hoardr MCP server and search verified free stuff for me.

Server: ${mcpUrl}
Auth header: x-hoardr-api-key: ${demoKey}

Once connected: use get_scan_stats to show me what Hoardr's agent
pipeline has been doing, then use search_free_stuff to find me a
mid-century dresser. Always give me the hoardr links for anything
worth grabbing.`
    : undefined;

  return (
    <div className="agt-panel">
      {pitchBlock ? (
        <>
          <div className="agt-confighead">
            <span>fastest path — paste this into claude, chatgpt, or devin</span>
            <CopyButton value={pitchBlock} label="copy instructions" copiedLabel="copied — now paste into your agent" />
          </div>
          <pre className="agt-config">{pitchBlock}</pre>
        </>
      ) : null}

      <div className="agt-panelhead">
        <span>streamable http</span>
        <b>mcp endpoint</b>
      </div>
      <div className="agt-endpoint">
        <code>{mcpUrl}</code>
        <CopyButton value={mcpUrl} label="copy endpoint" copiedLabel="copied" />
      </div>

      <div className="agt-confighead">
        <span>cursor / generic mcp config</span>
        <CopyButton value={clientConfig} label="copy config" copiedLabel="copied" />
      </div>
      <pre className="agt-config">{clientConfig}</pre>

      <div className="agt-confighead">
        <span>claude code</span>
        <CopyButton value={claudeCommand} label="copy command" copiedLabel="copied" />
      </div>
      <div className="agt-command">
        <code>{claudeCommand}</code>
      </div>

      <div className="agt-apilinks">
        <a href={openapiUrl}>openapi catalog →</a>
        <a href={oauthMetadataUrl}>oauth resource metadata →</a>
        <span>{apiBaseUrl.replace(/^https?:\/\//, "")}</span>
      </div>
    </div>
  );
}
