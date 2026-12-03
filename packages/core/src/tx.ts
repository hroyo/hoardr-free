export type Transactional<T> = {
  transaction<R>(fn: (tx: T) => Promise<R>): Promise<R>;
};

export async function inTransaction<T, R>(client: Transactional<T>, fn: (tx: T) => Promise<R>): Promise<R> {
  return client.transaction(fn);
}
