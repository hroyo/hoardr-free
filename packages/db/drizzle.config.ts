import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL_DIRECT is required. Run through pnpm db:push:dev or pnpm db:push:prod.");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: { url },
  extensionsFilters: ["postgis"],
  strict: true,
  verbose: true
});
