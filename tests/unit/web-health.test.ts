import { afterEach, describe, expect, it } from "vitest";
import { GET } from "../../apps/web/src/app/health/route";

const originalLane = process.env.HOARDR_LANE;

afterEach(() => {
  if (originalLane === undefined) delete process.env.HOARDR_LANE;
  else process.env.HOARDR_LANE = originalLane;
});

describe("web health lane proof", () => {
  it("reports the explicit lane", async () => {
    process.env.HOARDR_LANE = "dev";

    const response = GET(new Request("http://localhost/health"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok", lane: "dev" });
  });

  it("fails closed when the lane is missing", async () => {
    delete process.env.HOARDR_LANE;

    const response = GET(new Request("http://localhost/health"));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ status: "error" });
  });
});
