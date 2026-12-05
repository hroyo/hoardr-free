# Expo App Gate & Cross-Domain Authentication Findings

Research findings only — no product code or architecture decision is made here. This document answers how an authenticated user can pass the Expo Router app gate when the public entry point is the Next.js marketing domain.

## Executive answer

A user does **not** pass the Expo app gate merely because they landed on `https://hoardr.free`. Under ADR-7, `hoardr.free`/`www.hoardr.free` is only the Next.js content/marketing surface, while the product UI is the Expo app at `app.hoardr.free` (web) and in the native iOS/Android apps. Those are separate browser origins and separate client storage universes.

The user passes the Expo gate only when the Expo product app itself can rehydrate or obtain a valid Hoardr API session in *its own* client context:

- On product web (`app.hoardr.free`), from that origin's browser storage or cookie-backed session mechanism.
- On native iOS/Android, from `expo-secure-store`/Better Auth Expo client storage.
- After a fresh sign-in inside the product client.
- Optionally, after a deliberately designed OAuth-style handoff if seamless cross-platform sign-in becomes a product requirement.

The correct default for v0 is simple and consistent with ADR-7: **marketing links send users to the product app URL; sign-in happens inside the product app; `Stack.Protected` is a client navigation gate; the API sender gate remains the real security boundary.** Do not put Hoardr session tokens in redirect URLs, query strings, fragments, or custom-scheme links.

## Terminology correction

There is no Expo Router API literally named `ProtectedStack`. The stable Expo Router API is `Stack.Protected` (and equivalents such as `Tabs.Protected`). In this document, "the app gate" means the root navigator/session-gate pattern built with `Stack.Protected`.

## Current repository state

These are facts in the current tree, not criticism of the walking skeleton:

1. **No app gate exists yet.** `apps/mobile/src/app/_layout.tsx` currently renders a plain Expo Router `Stack` with no session provider or `Stack.Protected` guard. The home screen does its own signed-in/signed-out branching, while routes such as post, wants, pickups, listing detail, and exchange are still directly reachable and fail only when API calls reject.
2. **Native sessions are currently volatile.** `apps/mobile/src/lib/session-storage.tsx` and `.native.tsx` use an in-memory `Map`; a native app restart loses the session. Web uses `window.localStorage` in `session-storage.web.tsx`.
3. **The current API client uses an explicit session header.** `apps/mobile/src/lib/api.ts` sends `x-hoardr-session-token`, a deliberate decision recorded in `DECISIONS.md` (2026-12-04 entry beginning "Chose an explicit `x-hoardr-session-token` header"). This avoids depending on cross-site browser cookies in the client-only Expo web artifact.
4. **The API already enforces the real boundary.** `apps/api/src/middleware/auth.ts` accepts the signed Better Auth session cookie or the explicit session-token header, resolves a principal, and rejects untrusted senders. CORS is fail-closed to origins listed in `WEB_APP_ORIGINS` in `apps/api/src/app.ts`.
5. **Better Auth Expo integration is planned but not implemented.** `plans/archive/06-mobile-expo.md` calls for `@better-auth/expo` plus `expo-secure-store`; neither the server-side Expo plugin nor the client plugin is wired yet.
6. **The product web export is intentionally client-only.** `apps/mobile/app.json` uses `web.output: "single"`. ADR-7 in `ARCHITECTURE.md` says Expo is the entire product UI, the web export is client-only, and API routes/server functions in `apps/mobile` are forbidden because `apps/api` is the only backend authority.
7. **The prod domain split is already decided.** `DECISIONS.md` records `app.hoardr.free` for the Expo web app, `hoardr.free` plus `www.hoardr.free` for the Next.js marketing surface, and no custom dev-lane domains. The API host is still undecided, with `api.hoardr.free` only the natural candidate.
8. **No universal-link infrastructure exists yet.** There is no iOS `associatedDomains`, no Android App Links intent filter, no `public/.well-known/apple-app-site-association`, and no `assetlinks.json` in the mobile app today.

## Why `hoardr.free` authentication cannot automatically unlock `app.hoardr.free`

`https://hoardr.free` and `https://app.hoardr.free` are different origins. Browser `localStorage` is never shared between them. A host-only cookie set on one host is not sent to the other. Native apps also do not share the browser's `localStorage` or normal cookie jar with Safari/Chrome.

A parent-domain cookie scoped to `.hoardr.free` can be shared by browser subdomains, but that is only a browser-subdomain mechanism. It does not transfer authentication into the native app, and it does not write product-web `localStorage` from the marketing origin. It also widens the session-cookie blast radius to every current and future subdomain. It therefore cannot be the complete answer even if it later becomes part of a browser-only continuity design.

The important mental model is:

- Landing on marketing proves nothing about product authentication.
- Product web authentication belongs to the product web origin.
- Native authentication belongs to the native app's secure storage.
- The API is the only authority that decides whether any presented credential is valid.

## How users should pass the gate in each realistic flow

### 1. Desktop or mobile browser, no native app installed

Recommended flow:

1. User lands on `https://hoardr.free` or `https://www.hoardr.free`.
2. Marketing CTA links directly to a product URL on `https://app.hoardr.free`, either the root or a deep product route.
3. The Expo web bundle loads on the product origin.
4. The session provider asynchronously rehydrates the product-origin session.
5. While rehydration is pending, the gate must remain in a loading/splash state rather than treating the user as signed out.
6. If a valid session exists, `Stack.Protected guard={true}` admits the protected route.
7. If no valid session exists, the guard sends the user to sign-in. After successful sign-in, the user returns to the protected product area.

No token needs to move from the marketing origin for this flow. If the user previously signed in on `app.hoardr.free` in the same browser/profile, the session is already in the correct origin. If not, they authenticate there.

### 2. Mobile browser with the native app installed

Recommended flow:

1. Marketing links use ordinary HTTPS product URLs on `app.hoardr.free`, not custom `hoardr://` links.
2. Once iOS Universal Links and Android App Links are configured, the operating system opens the installed native app for approved product paths.
3. If the app is not installed, the same URL falls back to the Expo web app at that exact product URL.
4. Inside native, the gate reads the native secure session store. If the user had previously signed in natively, they pass. If not, they sign in natively.
5. The deep link target is a route concern, not an auth concern. Universal links preserve the destination path; they do not transfer authentication.

This is the best web/native continuity pattern because the same URL works in both worlds. It does not eliminate separate native authentication unless a secure account-mediated handoff is added.

### 3. Native cold start or deep link into a protected route

Expo Router protected routes are checked even for direct deep links, but session restoration is asynchronous on native. The gate must distinguish three states:

- loading/unknown,
- authenticated,
- unauthenticated.

If "unknown" is treated as unauthenticated, valid users will be bounced to sign-in before `expo-secure-store` or Better Auth finishes rehydrating. Expo's authentication guide therefore recommends a session context plus splash/loading controller. This matters even more with Better Auth 1.7 because Expo secure-storage access is asynchronous.

A second UX detail needs explicit design: when an unauthenticated user deep-links into a protected route, `Stack.Protected` can redirect them to sign-in, but the product must decide how the intended destination is preserved and restored after sign-in. Do not assume the guard alone provides a complete return-to-deep-link journey.

## Expo Router best-practice findings

### What `Stack.Protected` is good at

`Stack.Protected` is the right client-side navigation primitive for Hoardr's app gate:

- Declare protected product screens under a guard that requires a session.
- Declare sign-in/sign-up under the inverse guard so authenticated users do not return to sign-in.
- Use SDK 58's `redirectTo` behavior when a failed guard should go to a specific route rather than the default anchor/first available screen.
- Nest guards only when there is genuinely hierarchical access, such as authenticated user versus admin/trust-tier surface.
- Keep each screen declared once; do not duplicate the same screen in multiple conditional groups.
- Treat sign-in/sign-out/deep-link transitions as verification-critical behavior, not just types. `Stack.Protected` is stable API, but upstream still has open SDK 58 behavior reports around fallback routes, blank flashes, and history preservation when guards change (Expo issue 54249). Device and web verification are required when this is implemented.

### What it is not

Expo's own documentation is explicit that protected screens are evaluated on the client only. They are not server-side authorization. Users may still request route HTML or JavaScript directly; hidden screens and hidden data are not the same thing. Hoardr's real protection must remain:

- API sender authentication and principal resolution,
- scope/authorization checks,
- Zod input validation,
- domain ownership rules,
- fail-closed CORS/trusted-origin configuration.

In other words, `Stack.Protected` is UX and navigation hygiene. The API gate is security.

## Middleware findings

### Expo Router `+middleware.ts`

Server middleware is stable in Expo SDK 58. It can run before requests reach routes, supports method/path matchers, and can perform redirects or header/cookie inspection.

However, it is not a fit for Hoardr's current product web architecture:

- It requires server output, or static output with API routes enabled, plus a deployed server.
- Hoardr deliberately uses client-only `web.output: "single"`.
- ADR-7 forbids API routes/server functions in `apps/mobile` because they would create a shadow backend outside `apps/api`.
- Middleware only runs for actual HTTP requests to the Expo server. It does not run for native screen transitions or client-side navigation, so native would still need `Stack.Protected`.
- Even if the architecture changed later, Expo middleware would be web-only defense-in-depth, not a replacement for API authorization.

There is also a documentation inconsistency worth knowing: the Expo authentication guide still contains an older note saying Expo Router web has no custom middleware, while the dedicated server-middleware page and the SDK 58 release notes describe server middleware as stable. For SDK 58, the dedicated middleware/release documentation is the accurate source. That still does not make it compatible with ADR-7.

### Next.js middleware on `hoardr.free`

Next.js middleware can run for requests to the Next.js marketing app, but it cannot protect the Expo app because the Expo app is served from a different host/deployment (`app.hoardr.free` on EAS Hosting). It also cannot write browser storage on the product origin.

A Next middleware/interstitial could theoretically redirect users from selected marketing URLs to product URLs, or help choose a web-versus-native entry path, but it should not become an authentication authority. That would conflict with ADR-7's marketing-only scope and add a second session interpretation layer. If used at all, treat it as routing convenience only, never as the gate.

### Hono/API middleware

The meaningful middleware in this system already exists: `apps/api` sender-gate middleware. Every product client, regardless of how pretty its navigation guard is, must present a valid credential there. Any future handoff design should be evaluated by whether it preserves this single-authority model.

## Better Auth Expo findings

Hoardr already uses Better Auth 1.7.x server-side. The Better Auth Expo integration is directly relevant when Plan 06 implements the real client session layer:

- The server should include the Better Auth Expo plugin.
- The client should use `createAuthClient` with the Expo client plugin.
- Native session/cookie material should be stored through `expo-secure-store`.
- Better Auth 1.7 made secure-storage access asynchronous; session rehydration and cookie reads must be awaited.
- The Expo plugin can manage secure cookies for auth requests and supports social-auth redirect handling through Expo's web-browser/deep-link flow.
- Production trusted origins must include the exact native schemes/origins Hoardr chooses. Development-only `exp://` wildcard origins must never become production configuration.
- Native schemes should ideally be reverse-domain-style/private-use schemes rather than generic names. The current `hoardr` and `hoardr-dev` schemes work as schemes but do not follow the stricter RFC 8252 recommendation.

One integration decision is still open: the current API client deliberately uses raw session tokens in `x-hoardr-session-token`, while Better Auth Expo's standard model centers on securely stored cookies/session data. The future implementation should either adapt the Better Auth client to the existing explicit-header contract or consciously revise that contract. That is an architecture/security decision, not a small refactor.

The current web persistence also has an explicit security tradeoff: a durable bearer token in `localStorage` is readable by any JavaScript running on the product origin, so XSS becomes session theft. A browser-cookie model can reduce that exposure with `HttpOnly`, `Secure`, and appropriate `SameSite` attributes, but cross-origin cookie auth would require exact-origin credentialed CORS; Hono CORS currently does not enable credentials. This is another reason the transport contract deserves a deliberate decision rather than accidental drift.

## Universal Links and Android App Links findings

Universal/App Links are the correct way to connect the marketing surface to the native app because they use normal HTTPS URLs and have a web fallback.

Key facts:

- iOS requires a two-way association: the domain hosts an Apple App Site Association file and the iOS app declares the domain in Associated Domains.
- Android requires a matching `assetlinks.json` association and verified intent filters.
- The association is host-specific. If users are meant to open `https://app.hoardr.free/...`, then `app.hoardr.free` must serve the association files.
- Expo Router web exports can copy files from the mobile app's `public/` directory, including `.well-known` files, and Expo documents exactly this EAS Hosting pattern.
- Adding associated domains or verified intent filters requires a new native build. EAS Update cannot add native entitlements or manifest entries.
- Custom schemes remain useful for development and as a secondary callback mechanism, but they are not the preferred public entry link. Schemes are not globally unique, can collide or be hijacked, and are often blocked in email clients.

There are two viable domain shapes:

1. **Use `app.hoardr.free` for product deep links.** This is the simplest shape because the web fallback is already the product UI. A marketing CTA on the apex points to the product host; if the native app is installed and the OS accepts the association, the link opens native, otherwise it opens product web. The caveat is browser behavior: direct browser navigation and same-host navigations can remain in the browser even when the app is installed, so this is not always the strongest "open in app" surface.
2. **Use a dedicated open-in-app host such as `go.hoardr.free`.** Apple’s universal-link guidance favors links that are not already the host the user is browsing. A dedicated link host can be optimized for open-in-app behavior and can fall back to an interstitial or redirect into `app.hoardr.free`. This is operationally cleaner for CTAs, but it is a new production subdomain/resource and would need an explicit lane-inventory/domain decision before implementation.

Recommended posture: do not silently introduce a new subdomain. If minimizing domains matters most, use `app.hoardr.free`; if reliable open-in-app behavior matters most, evaluate `go.hoardr.free` as a deliberate founder/maintainer decision. Hosting association files on the marketing apex would create a weaker fallback because users without the app would land on marketing rather than product UI.

## Handoff options matrix

| Option | What it solves | Security/architecture assessment | Recommendation |
|---|---|---|---|
| Product-local sign-in only | Users authenticate separately in product web and native | Simple, no token transfer, aligned with ADR-7; costs an extra sign-in per platform | **Recommended v0 default** |
| Universal/App Links to product URLs | Preserves destination and chooses native when installed | No auth transfer; requires new native build and exact-host association files | **Recommended addition** |
| Dedicated open-in-app link host (`go.hoardr.free`) | More reliable open-in-app CTAs and clean fallback/interstitial behavior | No auth transfer; introduces a new subdomain/resource requiring explicit domain and lane-inventory decisions | **Strong option, but needs explicit decision** |
| OAuth 2.1 authorization-code + PKCE handoff | Seamless cross-platform sign-in when already authenticated in a browser context | Standard one-time-code pattern; must use registered redirect URIs, state, short-lived single-use codes; meaningful implementation complexity | **Best option if seamless handoff becomes a requirement** |
| Parent-domain Better Auth cookie on `.hoardr.free` | Browser-only continuity across subdomains | Does not solve native; requires careful SameSite/HTTPS/CORS/CSRF design; expands cookie exposure to all subdomains; conflicts with current explicit-header decision | **Not primary; possible browser-only complement after explicit decision** |
| Long-lived session token in URL query/fragment/custom scheme | Appears convenient | Token leakage through browser history, logs, analytics, referers, or hijacked schemes; fragments reduce server visibility but do not make this a sound protocol | **Reject** |
| Expo server middleware | Server-side web request checks inside Expo | Architecturally blocked by client-only ADR-7 and irrelevant to native/client-side navigation | **Do not use under current architecture** |
| Next.js middleware as auth gate | Redirects on marketing domain | Cannot guard EAS/product origin and cannot write product storage; risks making marketing an auth authority | **Do not use as gate; optional routing convenience only** |

## Recommended implementation direction when this becomes a code task

These are sequencing recommendations only, not implementation in this PR:

1. **Adopt the product-local session model explicitly.** Marketing does not authenticate users; product does. CTAs send users to product URLs.
2. **Implement the real root gate in `apps/mobile`.** Use a session provider, asynchronous rehydration, splash/loading behavior, and `Stack.Protected` rather than per-screen ad-hoc checks.
3. **Replace volatile native storage.** Follow Plan 06: Better Auth Expo client plus `expo-secure-store`, with explicit handling of Better Auth 1.7's async storage behavior.
4. **Resolve the session-transport contract.** Decide whether the Better Auth Expo cookie model or the existing explicit `x-hoardr-session-token` model is canonical before building more client surface.
5. **Decide the link host, then configure Universal/App Links.** Either use `app.hoardr.free` for the simplest product-web fallback or deliberately add `go.hoardr.free` for stronger open-in-app CTAs. Host association files on the exact link host, ship a new native build with the corresponding entitlements/intent filters, and treat dev-lane association separately using the dev Expo host if needed.
6. **Preserve deep-link intent through sign-in.** Design this as a product flow; do not assume the guard alone restores the original route.
7. **Only add seamless handoff if product requirements demand it.** Use authorization-code + PKCE or an equivalently strict one-time-code exchange. Never pass long-lived session tokens through URLs.
8. **Keep `apps/api` as the only enforcement authority.** Every client gate can be bypassed; the API sender gate must remain fail-closed.

## Open decisions for founders/maintainers

1. Is separate sign-in on web and native acceptable for v0? If yes, no complex auth handoff is needed.
2. Should browser product sessions continue using explicit tokens in web storage, or should browser clients move toward Better Auth cookie sessions with credentialed API requests?
3. Which redirect URIs will be canonical for native auth: HTTPS Universal Links only, custom scheme fallback, or both?
4. Should the API host become `api.hoardr.free`? That choice affects trusted origins, cookie scope, OAuth issuer/callbacks, and mobile build env values.
5. Should any marketing-domain middleware exist at all? Current findings say it is unnecessary for authentication.
6. Should Hoardr introduce `go.hoardr.free` as a dedicated open-in-app link host, or keep the surface to `app.hoardr.free` only?
7. Should native callback schemes remain `hoardr`/`hoardr-dev`, or migrate toward reverse-domain-style schemes before public OAuth/social flows depend on them?

## Sources

Internal references:

- `ARCHITECTURE.md` — ADR-1, ADR-2, ADR-7; especially the product-surface decision.
- `DECISIONS.md` — 2026-12-04 entries for domain split, web output, EAS Hosting, and explicit session-token transport.
- `plans/archive/06-mobile-expo.md` — intended Better Auth Expo, SecureStore, Expo Linking, and typed-client direction.
- `plans/archive/07-web-gtm.md` — Next.js marketing-only scope.
- `apps/mobile/src/app/_layout.tsx` — current unguarded root navigator.
- `apps/mobile/src/lib/api.ts` — current explicit-token API client.
- `apps/mobile/src/lib/session-storage.tsx` and `session-storage.web.tsx` — current volatile/web storage split.
- `apps/api/src/middleware/auth.ts` and `apps/api/src/app.ts` — actual sender gate and fail-closed CORS.

External references:

- Expo Router protected routes: <https://docs.expo.dev/router/advanced/protected/>
- Expo Router authentication guide: <https://docs.expo.dev/router/advanced/authentication/>
- Expo Router server middleware: <https://docs.expo.dev/router/web/middleware/>
- Expo Router SDK 58 release notes: <https://expo.dev/blog/expo-router-sdk-58-even-more-native>
- Expo linking overview: <https://docs.expo.dev/linking/overview/>
- Expo iOS Universal Links: <https://docs.expo.dev/linking/ios-universal-links/>
- Expo/EAS universal-and-app-links guide: <https://expo.dev/blog/universal-and-app-links>
- Apple universal-link behavior/debugging: <https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links>
- RFC 8252, OAuth for native apps: <https://www.rfc-editor.org/info/rfc8252/>
- Expo SDK 58 protected-route behavior umbrella issue: <https://github.com/expo/expo/issues/54249>
- Better Auth Expo integration: <https://better-auth.com/docs/integrations/expo>
- Better Auth 1.7 upgrade notes: <https://better-auth.com/docs/guides/1-7-upgrade-guide>
