// Base/native clipboard implementation. Uses React Native's bundled Clipboard
// because expo-clipboard is not yet a declared dependency — when the
// orchestrator adds it via `npx @expo/agent-cli install expo-clipboard`, this
// file should switch to `expo-clipboard`'s setStringAsync.
import { Clipboard } from "react-native";

export async function copyTextToClipboard(value: string): Promise<void> {
  Clipboard.setString(value);
}
