import boundaries from "eslint-plugin-boundaries";
import nextPlugin from "@next/eslint-plugin-next";
import tseslint from "typescript-eslint";

const element = (type) => ({ element: { type } });
const allowLocal = (from, types) => ({ from: element(from), allow: { to: { element: { types } } } });

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.expo/**",
      "**/dist/**",
      "**/.turbo/**",
      "**/*.config.*",
      "apps/web/next-env.d.ts",
      "apps/mobile/AGENTS.md"
    ]
  },
  {
    files: ["apps/**/*.{ts,tsx}", "packages/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaVersion: 2022, sourceType: "module" }
    },
    plugins: { boundaries, "@next/next": nextPlugin },
    settings: {
      "import/resolver": {
        typescript: {
          project: ["tsconfig.base.json", "apps/*/tsconfig.json", "packages/*/tsconfig.json"],
          alwaysTryTypes: true
        },
        node: { extensions: [".js", ".jsx", ".ts", ".tsx"] }
      },
      "boundaries/root-path": ".",
      "boundaries/elements": [
        { type: "contracts", pattern: "packages/contracts/src" },
        { type: "brand", pattern: "packages/brand/src" },
        { type: "db", pattern: "packages/db/src" },
        { type: "domain-identity", pattern: "packages/core/src/domains/identity" },
        { type: "domain-ledger", pattern: "packages/core/src/domains/ledger" },
        { type: "domain-supply", pattern: "packages/core/src/domains/supply" },
        { type: "domain-judge", pattern: "packages/core/src/domains/judge" },
        { type: "domain-demand", pattern: "packages/core/src/domains/demand" },
        { type: "domain-transactions", pattern: "packages/core/src/domains/transactions" },
        { type: "domain-gtm", pattern: "packages/core/src/domains/gtm" },
        { type: "core", pattern: "packages/core/src" },
        { type: "evals", pattern: "packages/evals/src" },
        { type: "api", pattern: "apps/api/src" },
        { type: "worker", pattern: "apps/worker/src" },
        { type: "actors", pattern: "apps/actors/src" },
        { type: "mobile", pattern: "apps/mobile/src" },
        { type: "web", pattern: "apps/web/src" }
      ]
    },
    rules: {
      "boundaries/dependencies": ["error", {
        default: "disallow",
        checkInternals: false,
        policies: [
          { from: element("contracts"), allow: { to: element("contracts") } },
          { from: element("brand"), allow: { to: element("brand") } },
          { from: element("db"), allow: { to: { element: { types: ["db", "contracts"] } } } },
          { from: element("core"), allow: { to: { element: { types: ["core", "contracts", "db", "domain-identity", "domain-ledger", "domain-supply", "domain-judge", "domain-demand", "domain-transactions", "domain-gtm"] } } } },
          { from: element("api"), allow: { to: { element: { types: ["api", "contracts", "core", "db", "domain-identity", "domain-ledger", "domain-supply", "domain-judge", "domain-demand", "domain-transactions", "domain-gtm"] } } } },
          { from: { element: { types: ["domain-identity", "domain-ledger", "domain-supply", "domain-judge", "domain-demand", "domain-transactions", "domain-gtm"] } }, allow: { to: { element: { types: ["contracts", "core"] } } } },
          { from: element("evals"), allow: { to: { element: { types: ["evals", "contracts", "core", "db"] } } } },
          { from: element("worker"), allow: { to: { element: { types: ["worker", "contracts"] } } } },
          { from: element("actors"), allow: { to: { element: { types: ["actors", "contracts"] } } } },
          { from: element("mobile"), allow: { to: { element: { types: ["mobile", "contracts", "brand"] } } } },
          { from: element("web"), allow: { to: { element: { types: ["web", "contracts", "brand"] } } } },
          allowLocal("db", ["contracts"]),
          allowLocal("core", ["contracts", "db"]),
          allowLocal("api", ["contracts", "core", "db"]),
          allowLocal("evals", ["contracts", "core", "db"]),
          allowLocal("worker", ["contracts"]),
          allowLocal("actors", ["contracts"]),
          allowLocal("mobile", ["contracts", "brand"]),
          allowLocal("web", ["contracts", "brand"])
        ]
      }],
      "boundaries/external": ["error", {
        default: "allow",
        policies: [
          {
            from: { element: { types: ["domain-identity", "domain-ledger", "domain-supply", "domain-judge", "domain-demand", "domain-transactions", "domain-gtm"] } },
            disallow: ["@aws-sdk/client-s3", "@vercel/queue", "@vercel/sandbox", "@neondatabase/serverless", "ai", "better-auth", "drizzle-orm", "postgres", "resend", "stripe"],
            message: "Domain modules must depend on ports, not vendor SDKs. Repair: move this integration behind packages/core/src/ports and inject it."
          }
        ]
      }]

    }
  },
  {
    files: ["apps/mobile/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-properties": ["error", {
        object: "Platform",
        property: "OS",
        message: "Use platform file variants (.ios.tsx/.android.tsx/.web.tsx/.native.tsx) instead of runtime Platform.OS branching."
      }],
      "no-restricted-syntax": ["error", {
        selector: "ImportDeclaration[source.value='react-native'] > ImportSpecifier[imported.name='Text']",
        message: "Use ScaledText from @/components/ui/ScaledText — Settings → Text size must reach every label."
      }, {
          selector: "ImportDeclaration[source.value='react-native'] > ImportSpecifier[imported.name='TextInput']",
          message: "Use ScaledTextInput from @/components/ui/ScaledTextInput — typed text must follow the in-app text-size setting."
        }, {
          selector: "ImportDeclaration[source.value='react-native'] > ImportSpecifier[imported.name='Pressable']",
          message: "Use Pressable from @/components/ui/Pressable — it guarantees pressed-state feedback on every tap."
        }]
    }
  },
  {
    // Design-system layer: the canonical Scaled/Pressable implementations
    // legitimately wrap the raw RN primitives these rules ban.
    files: ["apps/mobile/src/components/ui/**"],
    rules: {
      "no-restricted-syntax": "off"
    }
  }
);
