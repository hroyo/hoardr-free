import { afterEach, describe, expect, it } from "vitest";
import { GET } from "../../apps/web/src/app/health/route";

const original = {
  lane: process.env.HOARDR_LANE,
  version: process.env.HOARDR_VERSION,
  revision: process.env.HOARDR_REVISION
};

afterEach(() => {
  for (const [key, value] of [["HOARDR_LANE", original.lane], ["HOARDR_VERSION", original.version], ["HOARDR_REVISION", original.revision]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("web health lane proof", () => {
  it("reports the explicit lane, version, and revision", async () => {
    process.env.HOARDR_LANE = "dev";
    process.env.HOARDR_VERSION = "1.2.3";
    process.env.HOARDR_REVISION = "abc123";

    const response = GET(new Request("http://localhost/health"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok", lane: "dev", version: "1.2.3", revision: "abc123" });
  });

  it("fails closed when the lane is missing", async () => {
    delete process.env.HOARDR_LANE;

    const response = GET(new Request("http://localhost/health"));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ status: "error" });
  });
});
