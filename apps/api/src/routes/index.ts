import { Hono } from "hono";
import { identityRoutes } from "./identity.js";
import { ledgerRoutes } from "./ledger.js";
import { supplyRoutes } from "./supply.js";
import { judgeRoutes } from "./judge.js";
import { demandRoutes } from "./demand.js";
import { feedRoutes } from "./feed.js";
import { transactionsRoutes } from "./transactions.js";
import { gtmRoutes } from "./gtm.js";

export function createApiRoutes() {
  const routes = new Hono();
  routes.route("/v1/identity", identityRoutes);
  routes.route("/v1/ledger", ledgerRoutes);
  routes.route("/v1/supply", supplyRoutes);
  routes.route("/v1/judge", judgeRoutes);
  routes.route("/v1/demand", demandRoutes);
  routes.route("/v1/feed", feedRoutes);
  routes.route("/v1/transactions", transactionsRoutes);
  routes.route("/v1/gtm", gtmRoutes);
  return routes;
}
