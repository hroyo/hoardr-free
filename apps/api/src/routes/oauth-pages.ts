import type { Context } from "hono";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { getApiServices } from "../realtime/composition.js";

const AUTH_BASE_PATH = "/v1/identity/auth";

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function html(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Hoardr</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;margin:0;background:#f7f4ec;color:#17211b;display:grid;place-items:center;min-height:100vh}
    main{width:min(440px,calc(100vw - 32px));background:white;border:1px solid #ddd6c7;border-radius:16px;padding:28px;box-shadow:0 12px 40px #0001}
    h1{font-size:24px;margin:0 0 8px}p{color:#526058;line-height:1.45}label{display:block;font-weight:650;margin:16px 0 6px}
    input{width:100%;box-sizing:border-box;border:1px solid #c8c0af;border-radius:8px;padding:10px;font:inherit}
    button{width:100%;margin-top:18px;border:0;border-radius:8px;background:#194d32;color:white;padding:11px;font:inherit;font-weight:700;cursor:pointer}
    button.secondary{background:#e9e2d2;color:#17211b}.error{color:#9b241c;min-height:1.4em}.scopes{font-family:ui-monospace,monospace;background:#f4efe4;padding:10px;border-radius:8px;word-break:break-word}
    hr{border:0;border-top:1px solid #e4ddcf;margin:24px 0}small{color:#69766e}
  </style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function signedOAuthQuery(requestUrl: string): string | undefined {
  const params = new URL(requestUrl).searchParams;
  const signed = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  const query = new URLSearchParams([...params].filter(([key]) => signed.has(key))).toString();
  return query || undefined;
}

async function verifiedSignedQuery(c: Context): Promise<{ encoded: string; params: URLSearchParams } | Response> {
  const encoded = signedOAuthQuery(c.req.url);
  if (!encoded) return c.text("Missing signed OAuth query.", 400);
  const { secret } = await getApiServices().betterAuth.$context;
  if (!(await verifyOAuthQueryParams(encoded, secret))) return c.text("Invalid or expired signed OAuth query.", 400);
  return { encoded, params: new URLSearchParams(encoded) };
}

export function loginPage(c: Context): Response {
  const body = `
<h1>Sign in to Hoardr</h1>
<p>Sign in to continue the authorization request. Your credentials are sent only to this Hoardr API host.</p>
<label for="email">Email</label><input id="email" type="email" autocomplete="email" required>
<label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required>
<button id="signin">Sign in and continue</button>
<div class="error" id="error"></div>
<hr>
<p><small>New here? Create an account and continue the same authorization request.</small></p>
<label for="name">Name</label><input id="name" autocomplete="name">
<button id="signup" class="secondary">Create account and continue</button>
<script>
const oauthQuery = window.location.search.replace(/^\\?/, "");
const error = document.getElementById("error");
async function continueWithSession(path, extra) {
  error.textContent = "";
  const response = await fetch(${JSON.stringify(AUTH_BASE_PATH)} + path, {
    method: "POST",
    headers: { "content-type": "application/json", "accept": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({
      email: document.getElementById("email").value,
      password: document.getElementById("password").value,
      oauth_query: oauthQuery,
      ...extra
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    error.textContent = data.message || data.error_description || "Sign-in failed.";
    return;
  }
  if (data.url) window.location.assign(data.url);
  else error.textContent = "Signed in, but the authorization flow did not return a continuation URL.";
}
document.getElementById("signin").addEventListener("click", () => continueWithSession("/sign-in/email", {}));
document.getElementById("signup").addEventListener("click", () => continueWithSession("/sign-up/email", { name: document.getElementById("name").value || document.getElementById("email").value }));
</script>`;
  return c.html(html("Sign in", body));
}

export async function consentPage(c: Context): Promise<Response> {
  const verified = await verifiedSignedQuery(c);
  if (verified instanceof Response) return verified;
  const clientId = verified.params.get("client_id") ?? "unknown client";
  const scope = verified.params.get("scope") ?? "";
  const redirectUri = verified.params.get("redirect_uri") ?? "";
  let redirectTarget = redirectUri;
  try {
    redirectTarget = new URL(redirectUri).host || redirectUri;
  } catch {}
  const body = `
<h1>Authorize access?</h1>
<p><strong>${escapeHtml(clientId)}</strong> is asking for access to Hoardr.</p>
<p>The authorization response will be sent to: <strong>${escapeHtml(redirectTarget)}</strong></p>
<p>Requested scopes:</p><div class="scopes">${escapeHtml(scope || "default scopes")}</div>
<button id="accept">Allow</button>
<button id="deny" class="secondary">Deny</button>
<div class="error" id="error"></div>
<script>
const oauthQuery = ${JSON.stringify(verified.encoded)};
async function decide(accept) {
  const response = await fetch(${JSON.stringify(`${AUTH_BASE_PATH}/oauth2/consent`)}, {
    method: "POST",
    headers: { "content-type": "application/json", "accept": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ accept, oauth_query: oauthQuery })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    document.getElementById("error").textContent = data.message || data.error_description || "Consent failed.";
    return;
  }
  if (data.url) window.location.assign(data.url);
}
document.getElementById("accept").addEventListener("click", () => decide(true));
document.getElementById("deny").addEventListener("click", () => decide(false));
</script>`;
  return c.html(html("Authorize", body));
}
