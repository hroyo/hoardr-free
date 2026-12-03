import { createOutboxQueueCallback } from "@hoardr/core/ports/queue/outbox-callback";
import { getApiServices } from "../../src/realtime/composition";

export const POST = createOutboxQueueCallback(async (message) => {
  await getApiServices().outboxDelivery.deliverMessage(message);
});
