import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertNoImplicitDotenv, controlledInheritedEnv, loadLaneEnv, validateLaneDistinction, validateLaneValues } from "../../scripts/lane/env.js";

const cleanup: string[] = [];

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), "hoardr-lane-env-"));
  cleanup.push(root);
  return root;
}

afterEach(() => {
  while (cleanup.length > 0) rmSync(cleanup.pop()!, { recursive: true, force: true });
});

describe("lane env loading", () => {
  it("loads exactly one explicit lane file", () => {
    const root = fixtureRoot();
    mkdirSync(join(root, "env"), { recursive: true });
    writeFileSync(join(root, "env", "dev.env"), "HOARDR_LANE=dev\nDATABASE_URL=postgresql://u:p@example.neon.tech/db\nNEON_DATABASE_HOST=example.neon.tech\n");

    const loaded = loadLaneEnv(root, "dev");

    expect(loaded.files).toEqual([join(root, "env", "dev.env")]);
    expect(loaded.values.HOARDR_LANE).toBe("dev");
  });

  it("refuses a missing lane file instead of merging fallback files", () => {
    const root = fixtureRoot();
    mkdirSync(join(root, "env"), { recursive: true });
    writeFileSync(join(root, "env", "dev.local.env"), "HOARDR_LANE=dev\n");

    expect(() => loadLaneEnv(root, "dev")).toThrow(/Missing env\/dev\.env/);
  });

  it("rejects database URLs whose host does not match the declared lane host", () => {
    expect(() => validateLaneValues({
      HOARDR_LANE: "dev",
      DATABASE_URL: "postgresql://u:p@wrong.neon.tech/hoardr",
      NEON_DATABASE_HOST: "expected.neon.tech"
    }, "dev")).toThrow(/does not match NEON_DATABASE_HOST/);
  });


  it("rejects public API hosts that do not exactly match the expected host", () => {
    expect(() => validateLaneValues({
      HOARDR_LANE: "dev",
      EXPO_PUBLIC_HOARDR_LANE: "dev",
      API_BASE_URL: "https://dev-api.example.com",
      EXPO_PUBLIC_API_BASE_URL: "https://dev-api.example.com",
      EXPO_PUBLIC_EXPECTED_API_HOST: "evil-dev-api.example.com"
    }, "dev")).toThrow(/does not exactly match/);
  });

  it("rejects local web app URLs in prod lane config", () => {
    expect(() => validateLaneValues({
      HOARDR_LANE: "prod",
      NEXT_PUBLIC_WEB_APP_URL: "http://localhost:8081"
    }, "prod")).toThrow(/NEXT_PUBLIC_WEB_APP_URL/);
  });

  it("rejects server and mobile API URL drift", () => {
    expect(() => validateLaneValues({
      HOARDR_LANE: "dev",
      API_BASE_URL: "http://localhost:8787",
      EXPO_PUBLIC_API_BASE_URL: "https://dev-api.example.com",
      EXPO_PUBLIC_EXPECTED_API_HOST: "dev-api.example.com"
    }, "dev")).toThrow(/must match within a lane/);
  });

  it("rejects Postgres credentials in public mobile config", () => {
    expect(() => validateLaneValues({
      HOARDR_LANE: "dev",
      EXPO_PUBLIC_HOARDR_LANE: "dev",
      EXPO_PUBLIC_DATABASE_URL: "postgresql://u:p@example.neon.tech/hoardr"
    }, "dev")).toThrow(/must never be public mobile config/);
  });


  it("rejects identical real infrastructure values across dev and prod lane files", () => {
    const root = fixtureRoot();
    mkdirSync(join(root, "env"), { recursive: true });
    writeFileSync(join(root, "env", "dev.env"), "HOARDR_LANE=dev\nNEON_PROJECT_ID=same-project\n");
    writeFileSync(join(root, "env", "prod.env"), "HOARDR_LANE=prod\nNEON_PROJECT_ID=same-project\n");

    expect(() => validateLaneDistinction(root, { HOARDR_LANE: "dev", NEON_PROJECT_ID: "same-project" }, "dev")).toThrow(/lanes cannot prove they are distinct/);
  });

  it("detects nested implicit dotenv files", () => {
    const root = fixtureRoot();
    mkdirSync(join(root, "apps", "web"), { recursive: true });
    writeFileSync(join(root, "apps", "web", ".env.local"), "SECRET=x\n");

    expect(() => assertNoImplicitDotenv(root)).toThrow(/apps\/web\/\.env\.local/);
  });

  it("does not inherit lane-sensitive ambient environment variables", () => {
    process.env.DATABASE_URL = "postgresql://ambient-invalid";
    process.env.EXPO_PUBLIC_API_BASE_URL = "https://ambient-invalid";
    process.env.VERCEL_TOKEN = "cli-auth-token";
    process.env.EXPO_TOKEN = "eas-auth-token";

    const inherited = controlledInheritedEnv();

    expect(inherited.DATABASE_URL).toBeUndefined();
    expect(inherited.EXPO_PUBLIC_API_BASE_URL).toBeUndefined();
    expect(inherited.VERCEL_TOKEN).toBe("cli-auth-token");
    expect(inherited.EXPO_TOKEN).toBe("eas-auth-token");
    delete process.env.DATABASE_URL;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    delete process.env.VERCEL_TOKEN;
    delete process.env.EXPO_TOKEN;
  });
});
