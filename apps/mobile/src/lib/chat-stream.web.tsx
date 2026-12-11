import { agentChatStreamPath, type StreamAgentChatInput, type StreamAgentChatResult } from "./chat-contract";
import { AgentChatRequestError, createAgentSseParser, errorDetailsFromPayload } from "./chat-stream-core";

/** Web transport seam: native ReadableStream gives the lowest-latency path. */
export async function streamAgentChat(input: StreamAgentChatInput): Promise<StreamAgentChatResult> {
  const response = await fetch(`${input.apiBaseUrl}${agentChatStreamPath}`, {
    method: "POST",
    headers: {
      accept: "text/event-stream",
      "content-type": "application/json",
      ...input.credentialHeaders,
      "idempotency-key": input.request.clientMessageId
    },
    body: JSON.stringify(input.request),
    signal: input.signal ?? null
  });

  if (!response.ok) {
    const details = errorDetailsFromPayload(await response.text().catch(() => ""), response.status);
    throw new AgentChatRequestError(details.message, details.code);
  }
  if (!response.body) {
    throw new Error("Agent chat endpoint did not expose a readable stream in this browser.");
  }

  const parser = createAgentSseParser(input.onEvent);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail) parser.push(tail);
    return parser.end();
  } finally {
    reader.releaseLock();
  }
}
