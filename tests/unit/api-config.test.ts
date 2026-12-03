import { describe, expect, it } from "vitest";
import { assertApiLaneConfig } from "../../apps/api/src/config";

const valid = {
  HOARDR_LANE: "dev",
  DATABASE_URL: "postgresql://user:pass@example.neon.tech/hoardr",
  NEON_DATABASE_HOST: "example.neon.tech",
  API_BASE_URL: "http://localhost:8787"
} as NodeJS.ProcessEnv;

describe("API lane startup validation", () => {
  it("refuses to start without an explicit lane", () => {
    expect(() => assertApiLaneConfig({ ...valid, HOARDR_LANE: undefined })).toThrow(/HOARDR_LANE/);
  });

  it("accepts a database URL whose host exactly matches the lane host", () => {
    expect(assertApiLaneConfig(valid)).toEqual({ lane: "dev" });
  });

  it("rejects a database URL for the wrong host", () => {
    expect(() => assertApiLaneConfig({
      ...valid,
      DATABASE_URL: "postgresql://user:pass@wrong.neon.tech/hoardr"
    })).toThrow(/does not match NEON_DATABASE_HOST/);
  });

  it("rejects local database hosts in prod", () => {
    expect(() => assertApiLaneConfig({
      ...valid,
      HOARDR_LANE: "prod",
      DATABASE_URL: "postgresql://user:pass@localhost/hoardr",
      NEON_DATABASE_HOST: "localhost"
    })).toThrow(/must not target a local database/);
  });
});
