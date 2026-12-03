import { describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app";

const jsonHeaders = {
  "content-type": "application/json",
  "x-hoardr-internal-token": "test-internal-token",
  "idempotency-key": "smoke-key-1"
};

describe("Wave 0 API shell", () => {
  it("rejects missing sender credentials before the handler", async () => {
    const response = await createApp().fetch(new Request("http://test/v1/smoke", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "smoke-key-1" },
      body: JSON.stringify({ idempotencyKey: "smoke-key-1", text: "hello" })
    }));
    expect(response.status).toBe(401);
    expect((await response.json()).type).toBe("untrusted_sender");
  });

  it("rejects invalid input through the schema gate", async () => {
    const response = await createApp().fetch(new Request("http://test/v1/smoke", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ idempotencyKey: "smoke-key-1", text: "" })
    }));
    expect(response.status).toBe(400);
  });

  it("serves the smoke command with a Principal and trace id", async () => {
    const response = await createApp().fetch(new Request("http://test/v1/smoke", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ idempotencyKey: "smoke-key-1", text: "hello hoardr" })
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ status: "completed", echo: "hello hoardr", principalActorId: "internal-worker" });
    expect(body.traceId).toBeTruthy();
  });

  it("exposes health and OpenAPI without sender credentials", async () => {
    const app = createApp();
    const health = await app.fetch(new Request("http://test/health"));
    expect(health.status).toBe(200);
    await expect(health.json()).resolves.toMatchObject({
      status: "ok",
      lane: "test",
      version: expect.any(String),
      revision: expect.any(String)
    });
    const openapi = await app.fetch(new Request("http://test/openapi.json"));
    expect(openapi.status).toBe(200);
    expect((await openapi.json()).paths["/v1/smoke"]).toBeTruthy();
  });
});
