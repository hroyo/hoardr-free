import { Hono } from "hono";
import { identityRoutes } from "./identity";
import { ledgerRoutes } from "./ledger";
import { supplyRoutes } from "./supply";
import { judgeRoutes } from "./judge";
import { demandRoutes } from "./demand";
import { transactionsRoutes } from "./transactions";
import { gtmRoutes } from "./gtm";

export function createApiRoutes() {
  const routes = new Hono();
  routes.route("/v1/identity", identityRoutes);
  routes.route("/v1/ledger", ledgerRoutes);
  routes.route("/v1/supply", supplyRoutes);
  routes.route("/v1/judge", judgeRoutes);
  routes.route("/v1/demand", demandRoutes);
  routes.route("/v1/transactions", transactionsRoutes);
  routes.route("/v1/gtm", gtmRoutes);
  return routes;
}
