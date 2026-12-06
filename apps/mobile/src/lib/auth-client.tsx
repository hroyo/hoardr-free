// Resolution shim — Metro resolves the platform variant (auth-client.native.ts
// or auth-client.web.ts) directly; this file exists only so tsc/eslint can
// resolve the bare import. Do not add code here.
export * from "./auth-client.native";
