import { Hono } from "hono";

export const supplyRoutes = new Hono().get("/", (c) => c.json({
  domain: "supply",
  status: "wave0_stub",
  message: "Typed shell only; domain implementation arrives in the owning Wave 1 track."
}));
