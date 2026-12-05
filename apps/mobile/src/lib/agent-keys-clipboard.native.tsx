import { setStringAsync } from "expo-clipboard";

export async function copyTextToClipboard(value: string): Promise<void> {
  await setStringAsync(value);
}
