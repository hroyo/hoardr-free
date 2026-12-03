import { Hono } from "hono";

export const gtmRoutes = new Hono().get("/", (c) => c.json({
  domain: "gtm",
  status: "wave0_stub",
  message: "Typed shell only; domain implementation arrives in the owning Wave 1 track."
}));
