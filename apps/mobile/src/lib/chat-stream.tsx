import { agentChatStreamPath, type StreamAgentChatInput, type StreamAgentChatResult } from "./chat-contract";
import { AgentChatRequestError, createAgentSseParser, errorDetailsFromPayload } from "./chat-stream-core";

/**
 * Native transport seam. React Native's fetch streaming support is not relied on
 * here: XMLHttpRequest exposes incremental responseText while the connection is
 * open, so text deltas reach the composer with conversational latency. The web
 * variant uses ReadableStream instead; both parse the exact contract in
 * chat-contract.ts and can be replaced independently when WS3b lands.
 */
export async function streamAgentChat(input: StreamAgentChatInput): Promise<StreamAgentChatResult> {
  return new Promise<StreamAgentChatResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const parser = createAgentSseParser(input.onEvent);
    let consumedLength = 0;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      input.signal?.removeEventListener("abort", onAbort);
      reject(error);
    };

    const succeed = (result: StreamAgentChatResult) => {
      if (settled) return;
      settled = true;
      input.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const consumeAvailableText = () => {
      if (settled || xhr.status < 200 || xhr.status >= 300) return;
      const responseText = typeof xhr.responseText === "string" ? xhr.responseText : "";
      if (responseText.length <= consumedLength) return;
      const chunk = responseText.slice(consumedLength);
      consumedLength = responseText.length;
      try {
        parser.push(chunk);
      } catch (cause) {
        xhr.abort();
        fail(cause instanceof Error ? cause : new Error("Could not parse the agent stream."));
      }
    };

    const onAbort = () => {
      xhr.abort();
      fail(new Error("Agent chat request was cancelled."));
    };

    xhr.open("POST", `${input.apiBaseUrl}${agentChatStreamPath}`);
    xhr.setRequestHeader("accept", "text/event-stream");
    xhr.setRequestHeader("content-type", "application/json");
    for (const [key, value] of Object.entries(input.credentialHeaders)) xhr.setRequestHeader(key, value);
    xhr.setRequestHeader("idempotency-key", input.request.clientMessageId);

    xhr.onprogress = consumeAvailableText;
    xhr.onreadystatechange = () => {
      if (xhr.readyState === xhr.LOADING || xhr.readyState === xhr.DONE) consumeAvailableText();
    };
    xhr.onload = () => {
      if (settled) return;
      if (xhr.status < 200 || xhr.status >= 300) {
        const details = errorDetailsFromPayload(typeof xhr.responseText === "string" ? xhr.responseText : "", xhr.status);
        fail(new AgentChatRequestError(details.message, details.code));
        return;
      }
      consumeAvailableText();
      if (settled) return;
      try {
        succeed(parser.end());
      } catch (cause) {
        fail(cause instanceof Error ? cause : new Error("Could not finish the agent stream."));
      }
    };
    xhr.onerror = () => fail(new Error("Agent chat could not reach the API. Check your connection and try again."));
    xhr.ontimeout = () => fail(new Error("Agent chat timed out. Try again."));
    xhr.onabort = () => fail(new Error("Agent chat request was cancelled."));

    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
        return;
      }
      input.signal.addEventListener("abort", onAbort, { once: true });
    }

    xhr.send(JSON.stringify(input.request));
  });
}
