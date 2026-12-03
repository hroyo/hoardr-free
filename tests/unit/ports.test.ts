import { describe, expect, it } from "vitest";
import { createInMemoryPorts } from "@hoardr/core/ports/test-doubles";

describe("core deterministic test doubles", () => {
  it("deduplicates queue and meter operations by idempotency key", async () => {
    const ports = createInMemoryPorts();
    const firstQueue = await ports.queue.enqueue({ topic: "outbox", payload: { a: 1 }, idempotencyKey: "queue-key-1" });
    const secondQueue = await ports.queue.enqueue({ topic: "outbox", payload: { a: 1 }, idempotencyKey: "queue-key-1" });
    expect(secondQueue.messageId).toBe(firstQueue.messageId);

    const firstCharge = await ports.meter.charge({ actorId: "agent_1", amountCents: 10, chargeKind: "api", idempotencyKey: "charge-key-1" });
    const secondCharge = await ports.meter.charge({ actorId: "agent_1", amountCents: 10, chargeKind: "api", idempotencyKey: "charge-key-1" });
    expect(secondCharge.chargeId).toBe(firstCharge.chargeId);
    expect(await ports.meter.getSpendCents("agent_1")).toBe(10);
  });

  it("provides deterministic storage, channel, realtime, and clock behavior", async () => {
    const ports = createInMemoryPorts();
    await ports.storage.putObject({ key: "mascot/source.png", body: "bytes", contentType: "image/png" });
    expect(new TextDecoder().decode(await ports.storage.getObject("mascot/source.png"))).toBe("bytes");
    const sent = await ports.channel.sendEmail({ to: "giver@example.com", subject: "s", text: "t", idempotencyKey: "email-key-1" });
    expect((await ports.channel.sendEmail({ to: "giver@example.com", subject: "s", text: "t", idempotencyKey: "email-key-1" })).messageId).toBe(sent.messageId);
    ports.clock.advance(1000);
    expect(ports.clock.isoNow()).toBe("2026-01-01T00:00:01.000Z");
  });
});
