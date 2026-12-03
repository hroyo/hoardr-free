const memory = new Map<string, string>();

export function getStoredValue(key: string): string | undefined {
  return memory.get(key);
}

export function setStoredValue(key: string, value: string): void {
  memory.set(key, value);
}

export function removeStoredValue(key: string): void {
  memory.delete(key);
}
