import { createMcpHandler, protectedResourceHandler, withMcpAuth } from "mcp-handler";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { Wave0SmokeInputSchema, Wave0SmokeResultSchema } from "@hoardr/contracts";

const smokeUiHtml = `<!doctype html><html><body style="background:#000;color:#fff;font-family:system-ui"><main><h1>hoardr wave 0 smoke</h1><p>REST and MCP are serving the same Zod contract.</p></main></body></html>`;

function verifyWave0Token(_req: Request, bearerToken?: string) {
  if (process.env.NODE_ENV !== "test" || !bearerToken) return undefined;
  if (bearerToken === "test-internal-token") {
    return {
      token: bearerToken,
      clientId: "wave0-test-client",
      scopes: ["mcp:smoke"],
      extra: { principal: { actorId: "internal-worker", actorType: "system", scopes: ["*"], trustTier: 5 } }
    };
  }
  if (bearerToken === "test-limited-token") {
    return { token: bearerToken, clientId: "wave0-limited-client", scopes: [] };
  }
  return undefined;
}

export function createWave0McpHandler() {
  const handler = createMcpHandler((server) => {
    registerAppTool(
      server,
      "wave0_smoke",
      {
        title: "Wave 0 smoke",
        description: "Validate the Wave 0 REST/MCP contract pipeline.",
        inputSchema: Wave0SmokeInputSchema,
        outputSchema: Wave0SmokeResultSchema,
        annotations: { readOnlyHint: true, idempotentHint: true },
        _meta: { ui: { resourceUri: "ui://hoardr/wave0-smoke.html" } }
      },
      async (args, ctx) => {
        const principal = ctx.http?.authInfo?.extra?.principal as { actorId?: string } | undefined;
        const output = {
          status: "completed" as const,
          echo: args.text,
          principalActorId: principal?.actorId ?? "unknown",
          traceId: ctx.http?.req?.headers.get("x-trace-id") ?? "mcp",
          verifiedAt: new Date().toISOString()
        };
        return {
          content: [{ type: "text", text: JSON.stringify(output) }],
          structuredContent: output
        };
      }
    );

    registerAppResource(
      server,
      "Wave 0 smoke card",
      "ui://hoardr/wave0-smoke.html",
      { description: "Minimal MCP Apps proof surface for the Wave 0 shell." },
      async () => ({
        contents: [{ uri: "ui://hoardr/wave0-smoke.html", mimeType: RESOURCE_MIME_TYPE, text: smokeUiHtml }]
      })
    );
  }, {
    serverInfo: { name: "hoardr-wave0", version: "0.0.0" },
    telemetry: false
  });

  return withMcpAuth(handler, verifyWave0Token, {
    required: true,
    requiredScopes: ["mcp:smoke"],
    resourceMetadataPath: "/.well-known/oauth-protected-resource"
  });
}

export function createProtectedResourceMetadataHandler() {
  return protectedResourceHandler({ authServerUrls: [process.env.BETTER_AUTH_URL ?? "http://localhost:8787"] });
}
