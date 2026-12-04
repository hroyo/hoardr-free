import { getApiServices } from "../realtime/composition.js";

export type AgentChatThreadRow = {
  id: string;
  userId: string;
};

export type AgentChatMessageRow = {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
};

export type AgentChatStore = {
  insertThread(thread: AgentChatThreadRow): Promise<boolean>;
  getThread(threadId: string): Promise<AgentChatThreadRow | undefined>;
  insertMessage(message: AgentChatMessageRow): Promise<boolean>;
  getMessage(messageId: string): Promise<AgentChatMessageRow | undefined>;
  updateMessageContent(messageId: string, content: string): Promise<void>;
  countMessages(threadId: string): Promise<number>;
  touchThread(threadId: string): Promise<void>;
};

/** Small in-memory implementation used by deterministic route/workflow tests. */
export class MemoryAgentChatStore implements AgentChatStore {
  readonly threads = new Map<string, AgentChatThreadRow>();
  readonly messages = new Map<string, AgentChatMessageRow>();

  async insertThread(thread: AgentChatThreadRow): Promise<boolean> {
    if (this.threads.has(thread.id)) return false;
    this.threads.set(thread.id, { ...thread });
    return true;
  }

  async getThread(threadId: string): Promise<AgentChatThreadRow | undefined> {
    const thread = this.threads.get(threadId);
    return thread ? { ...thread } : undefined;
  }

  async insertMessage(message: AgentChatMessageRow): Promise<boolean> {
    if (this.messages.has(message.id)) return false;
    this.messages.set(message.id, { ...message });
    return true;
  }

  async getMessage(messageId: string): Promise<AgentChatMessageRow | undefined> {
    const message = this.messages.get(messageId);
    return message ? { ...message } : undefined;
  }

  async updateMessageContent(messageId: string, content: string): Promise<void> {
    const message = this.messages.get(messageId);
    if (message) this.messages.set(messageId, { ...message, content });
  }

  async countMessages(threadId: string): Promise<number> {
    return [...this.messages.values()].filter((message) => message.threadId === threadId).length;
  }

  async touchThread(): Promise<void> {}
}

class PostgresAgentChatStore implements AgentChatStore {
  async insertThread(thread: AgentChatThreadRow): Promise<boolean> {
    const rows = await getApiServices().client.sql`
      insert into agent_threads (id, user_id) values (${thread.id}, ${thread.userId})
      on conflict (id) do nothing
    `;
    return rows.count === 1;
  }

  async getThread(threadId: string): Promise<AgentChatThreadRow | undefined> {
    const rows = await getApiServices().client.sql<Array<{ id: string; user_id: string }>>`
      select id, user_id from agent_threads where id = ${threadId} limit 1
    `;
    const row = rows[0];
    return row ? { id: row.id, userId: row.user_id } : undefined;
  }

  async insertMessage(message: AgentChatMessageRow): Promise<boolean> {
    const rows = await getApiServices().client.sql`
      insert into agent_messages (id, thread_id, role, content)
      values (${message.id}, ${message.threadId}, ${message.role}, ${message.content})
      on conflict (id) do nothing
    `;
    return rows.count === 1;
  }

  async getMessage(messageId: string): Promise<AgentChatMessageRow | undefined> {
    const rows = await getApiServices().client.sql<Array<{ id: string; thread_id: string; role: "user" | "assistant"; content: string }>>`
      select id, thread_id, role, content from agent_messages where id = ${messageId} limit 1
    `;
    const row = rows[0];
    return row ? { id: row.id, threadId: row.thread_id, role: row.role, content: row.content } : undefined;
  }

  async updateMessageContent(messageId: string, content: string): Promise<void> {
    await getApiServices().client.sql`
      update agent_messages set content = ${content} where id = ${messageId}
    `;
  }

  async countMessages(threadId: string): Promise<number> {
    const rows = await getApiServices().client.sql<Array<{ count: string | number }>>`
      select count(*) as count from agent_messages where thread_id = ${threadId}
    `;
    return Number(rows[0]?.count ?? 0);
  }

  async touchThread(threadId: string): Promise<void> {
    await getApiServices().client.sql`
      update agent_threads set updated_at = now() where id = ${threadId}
    `;
  }
}

const testStoreKey = "__HOARDR_AGENT_CHAT_STORE_FIXTURE__";
type StoreGlobal = typeof globalThis & { [testStoreKey]?: AgentChatStore };

export function setAgentChatStoreFixture(store: AgentChatStore | undefined): void {
  if (store) (globalThis as StoreGlobal)[testStoreKey] = store;
  else delete (globalThis as StoreGlobal)[testStoreKey];
}

/**
 * Store resolution is deliberately lazy: workflow step bundles must not open
 * database connections while the orchestration module is being transformed or
 * imported by the route layer.
 */
export function resolveAgentChatStore(): AgentChatStore {
  if (process.env.NODE_ENV === "test") {
    const fixture = (globalThis as StoreGlobal)[testStoreKey];
    if (fixture) return fixture;
  }
  return new PostgresAgentChatStore();
}
