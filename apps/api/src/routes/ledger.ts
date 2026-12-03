import { Hono } from "hono";

export const ledgerRoutes = new Hono().get("/", (c) => c.json({
  domain: "ledger",
  status: "wave0_stub",
  message: "Typed shell only; domain implementation arrives in the owning Wave 1 track."
}));
