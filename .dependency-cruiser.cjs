const repoInternal = "^(packages|apps)/";
const domainNames = ["identity", "ledger", "supply", "judge", "demand", "transactions", "gtm"];
const vendorPackages = ["@aws-sdk/client-s3", "@vercel/queue", "@vercel/sandbox", "@neondatabase/serverless", "ai", "better-auth", "drizzle-orm", "postgres", "resend", "stripe"];
const crossDomainRules = domainNames.map((domain) => ({
  name: `no-cross-domain-${domain}`,
  severity: "error",
  comment: "Domain modules must compose through application services and contracts, never import sibling domains. Repair: move shared types to packages/contracts or orchestrate through ports.",
  from: { path: `^packages/core/src/domains/${domain}/` },
  to: { path: "^packages/core/src/domains/", pathNot: `^packages/core/src/domains/${domain}/` }
}));
const vendorInDomainRule = {
  name: "no-direct-vendor-in-domain",
  severity: "error",
  comment: "Domain modules must depend on ports, not vendor SDKs. Repair: move this integration behind packages/core/src/ports and inject it.",
  from: { path: "^packages/core/src/domains/" },
  to: { path: "(^|/)node_modules/(\\.pnpm/)?(" + vendorPackages.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("/", "\\/")).join("|") + ")" }
};
const rule = (name, from, allowed) => ({
  name,
  severity: "error",
  comment: "Wave 0 package dependency DAG enforcement",
  from: { path: `^${from}/` },
  to: {
    path: repoInternal,
    pathNot: [`^${from}/`, ...allowed.map((target) => `^${target}/`)]
  }
});

module.exports = {
  forbidden: [
    ...crossDomainRules,
    vendorInDomainRule,
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
    rule("contracts-is-a-leaf", "packages/contracts", []),
    rule("brand-is-a-leaf", "packages/brand", []),
    rule("ui-only-brand", "packages/ui", ["packages/brand"]),
    rule("db-only-contracts", "packages/db", ["packages/contracts"]),
    rule("core-only-contracts-db", "packages/core", ["packages/contracts", "packages/db"]),
    rule("api-dag", "apps/api", ["packages/contracts", "packages/core", "packages/db"]),
    rule("evals-dag", "packages/evals", ["packages/contracts", "packages/core", "packages/db"]),
    rule("worker-contracts-only", "apps/worker", ["packages/contracts"]),
    rule("actors-contracts-only", "apps/actors", ["packages/contracts"]),
    rule("mobile-contracts-brand-only", "apps/mobile", ["packages/contracts", "packages/brand", "packages/ui"]),
    rule("web-contracts-brand-only", "apps/web", ["packages/contracts", "packages/brand", "packages/ui"])
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(\\.next|\\.expo|\\.turbo|dist|coverage)" },
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "default"],
      extensions: [".js", ".jsx", ".ts", ".tsx", ".json"]
    },
    reporterOptions: {
      text: { highlightFocused: true }
    }
  }
};
