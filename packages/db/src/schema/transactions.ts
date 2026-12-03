import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";

export const claims = pgTable("claims", {
  id: text("id").primaryKey(),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  claimantUserId: text("claimant_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  wantId: text("want_id"),
  settlementId: text("settlement_id"),
  status: text("status", { enum: ["PROPOSED", "AWAITING_APPROVAL", "RESERVED", "CONTACTING", "FULFILLED", "RELEASED", "FAILED", "DISPUTED"] }).notNull().default("RESERVED"),
  quantity: integer("quantity").notNull().default(1),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("claims_listing_idx").on(table.listingId),
  index("claims_claimant_idx").on(table.claimantUserId)
]);

export const transactionsTables = {
  claims
};
