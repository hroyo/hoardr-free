import { Stack } from "expo-router";

export default function RootLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="post" />
      <Stack.Screen name="wants" />
      <Stack.Screen name="listing/[id]" />
    </Stack>
  );
}
