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
  oauthMetadataUrl
}: {
  apiBaseUrl: string;
  mcpUrl: string;
  openapiUrl: string;
  oauthMetadataUrl: string;
}) {
  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        hoardr: {
          url: mcpUrl
        }
      }
    },
    null,
    2
  );
  const claudeCommand = `claude mcp add --transport http hoardr ${mcpUrl}`;

  return (
    <div className="agt-panel">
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
