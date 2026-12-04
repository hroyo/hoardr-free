/**
 * postgres.js pending queries are both thenables and composable SQL fragments.
 * This narrow structural type keeps the demand read model independent from the
 * concrete repository implementation, which is shared Wave 1 infrastructure.
 */
export type SqlExecutor = <Row = Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Row[]>;

/**
 * SqlDemandRepository is read-only shared infrastructure in this wave. Its
 * `sql` property is TypeScript-private rather than runtime-private, so the
 * demand domain can use the transaction-scoped executor without editing that
 * shared file. In-memory repositories simply do not expose it and use the
 * deterministic fallback path.
 */
export function sqlExecutorFromRepository(repository: unknown): SqlExecutor | undefined {
  const candidate = (repository as { sql?: unknown }).sql;
  return typeof candidate === "function" ? candidate as SqlExecutor : undefined;
}
