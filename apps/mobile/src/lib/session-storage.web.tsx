export function getStoredValue(key: string): string | undefined {
  return window.localStorage.getItem(key) ?? undefined;
}

export function setStoredValue(key: string, value: string): void {
  window.localStorage.setItem(key, value);
}

export function removeStoredValue(key: string): void {
  window.localStorage.removeItem(key);
}
