import { parseAgentStreamFrame, type AgentChatStreamEvent, type StreamAgentChatResult } from "./chat-contract";

function parseEventBlock(block: string): AgentChatStreamEvent | undefined {
  let eventName: string | undefined;
  const dataLines: string[] = [];

  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) {
      eventName = line.slice("event:".length).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice("data:".length).replace(/^ /, ""));
    }
  }

  if (!eventName) {
    // SSE comment-only heartbeats are transport noise, not agent payloads.
    if (dataLines.length === 0) return undefined;
    throw new Error("Malformed agent stream frame: missing event name.");
  }
  if (dataLines.length !== 1) {
    throw new Error(`Malformed agent stream frame: ${eventName} must carry exactly one JSON data line.`);
  }
  return parseAgentStreamFrame(eventName, dataLines[0]!);
}

/**
 * Incremental SSE parser shared by the web and native transport variants.
 * The documented contract uses LF-only framing; CRLF input is normalized as a
 * convenience for local test servers, not as a second wire format.
 */
export function createAgentSseParser(onEvent: (event: AgentChatStreamEvent) => void) {
  let buffer = "";
  let sawThread = false;
  let sawPayloadEvent = false;
  let sawDone = false;
  let sawTerminalError = false;
  let terminated = false;

  const emitBlock = (block: string) => {
    const event = parseEventBlock(block);
    if (!event) return;
    if (terminated) throw new Error("Malformed agent stream: payload arrived after a terminal frame.");
    if (event.type === "thread") {
      if (sawThread || sawPayloadEvent) throw new Error("Malformed agent stream: thread metadata must arrive first and only once.");
      sawThread = true;
    } else {
      if (!sawThread) throw new Error("Malformed agent stream: payload arrived before thread metadata.");
      sawPayloadEvent = true;
      if (event.type === "done") {
        sawDone = true;
        terminated = true;
      }
      if (event.type === "error") {
        sawTerminalError = true;
        terminated = true;
      }
    }
    onEvent(event);
  };

  const drain = () => {
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (part.trim()) emitBlock(part);
    }
  };

  return {
    push(chunk: string): void {
      buffer += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      drain();
    },
    end(): StreamAgentChatResult {
      if (buffer.trim()) {
        throw new Error("Agent stream ended with an incomplete SSE frame.");
      }
      if (!sawDone && !sawTerminalError) {
        throw new Error("Agent stream ended before a terminal done/error frame.");
      }
      return { sawDone, sawTerminalError };
    },
    abort(): StreamAgentChatResult {
      return { sawDone, sawTerminalError };
    }
  };
}

export class AgentChatRequestError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "AgentChatRequestError";
    this.code = code;
  }
}

export function errorDetailsFromPayload(text: string, status: number): { message: string; code?: string } {
  if (text) {
    try {
      const data = JSON.parse(text) as { message?: unknown; error?: unknown; type?: unknown };
      const message = typeof data.message === "string" && data.message
        ? data.message
        : typeof data.error === "string" && data.error
          ? data.error
          : text.slice(0, 240);
      return { message, code: typeof data.type === "string" ? data.type : undefined };
    } catch {
      // Non-JSON errors still carry useful operationally specific text below.
    }
    return { message: text.slice(0, 240) };
  }
  return { message: `Agent chat request failed with status ${status}.` };
}

export function errorMessageFromPayload(text: string, status: number): string {
  return errorDetailsFromPayload(text, status).message;
}

export async function errorMessageFromResponse(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  return errorMessageFromPayload(text, response.status);
}
