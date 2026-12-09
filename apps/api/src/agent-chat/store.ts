import { getApiServices } from "../realtime/composition.js";

export type AgentChatThreadRow = {
  id: string;
  userId: string;
  kind?: "general" | "project" | "give" | undefined;
  bundleId?: string | undefined;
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
  listLatestThreadForUser(userId: string, kind?: "general" | "project" | "give" | undefined, bundleId?: string | undefined): Promise<AgentChatThreadRow | undefined>;
  listMessages(threadId: string, limit: number): Promise<AgentChatMessageRow[]>;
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

  async listLatestThreadForUser(userId: string, kind?: "general" | "project" | "give" | undefined, bundleId?: string | undefined): Promise<AgentChatThreadRow | undefined> {
    const candidates = [...this.threads.values()].filter((thread) =>
      thread.userId === userId
      && (kind === undefined || (thread.kind ?? "general") === kind)
      && (bundleId === undefined || thread.bundleId === bundleId)
    );
    const latest = candidates[candidates.length - 1];
    return latest ? { ...latest } : undefined;
  }

  async listMessages(threadId: string, limit: number): Promise<AgentChatMessageRow[]> {
    return [...this.messages.values()].filter((message) => message.threadId === threadId).slice(-limit).map((message) => ({ ...message }));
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
      insert into agent_threads (id, user_id, kind, bundle_id) values (${thread.id}, ${thread.userId}, ${thread.kind ?? "general"}, ${thread.bundleId ?? null})
      on conflict (id) do nothing
    `;
    return rows.count === 1;
  }

  async getThread(threadId: string): Promise<AgentChatThreadRow | undefined> {
    const rows = await getApiServices().client.sql<Array<{ id: string; user_id: string; kind: "general" | "project" | "give"; bundle_id: string | null }>>`
      select id, user_id, kind, bundle_id from agent_threads where id = ${threadId} limit 1
    `;
    const row = rows[0];
    return row ? { id: row.id, userId: row.user_id, kind: row.kind, ...(row.bundle_id ? { bundleId: row.bundle_id } : {}) } : undefined;
  }

  async listLatestThreadForUser(userId: string, kind?: "general" | "project" | "give" | undefined, bundleId?: string | undefined): Promise<AgentChatThreadRow | undefined> {
    const rows = await getApiServices().client.sql<Array<{ id: string; user_id: string; kind: "general" | "project" | "give"; bundle_id: string | null }>>`
      select id, user_id, kind, bundle_id from agent_threads
      where user_id = ${userId}
        and (${kind ?? null}::text is null or kind = ${kind ?? "general"})
        and (${bundleId ?? null}::text is null or bundle_id = ${bundleId ?? null})
      order by updated_at desc
      limit 1
    `;
    const row = rows[0];
    return row ? { id: row.id, userId: row.user_id, kind: row.kind, ...(row.bundle_id ? { bundleId: row.bundle_id } : {}) } : undefined;
  }

  async listMessages(threadId: string, limit: number): Promise<AgentChatMessageRow[]> {
    const rows = await getApiServices().client.sql<Array<{ id: string; thread_id: string; role: "user" | "assistant"; content: string }>>`
      select id, thread_id, role, content from (
        select id, thread_id, role, content, created_at from agent_messages
        where thread_id = ${threadId}
        order by created_at desc
        limit ${limit}
      ) recent
      order by created_at asc
    `;
    return rows.map((row) => ({ id: row.id, threadId: row.thread_id, role: row.role, content: row.content }));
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
