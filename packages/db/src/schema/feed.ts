import { index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";

/**
 * user_listing_state — the serendipity feed's sensor (plan 21 §3).
 *
 * Durable storage holds *state and evidence*, never scores — rank is a
 * read-time derivative. Interactions are milestone columns rather than a
 * single status enum because the sequence is cumulative (see → open → save →
 * pass → undo → claim) and a shared slot would overwrite the earlier
 * milestones that explain the later ones. `suppressed_*` is a system overlay
 * (saturation, learned aversion), distinct in kind from user action.
 *
 * Serving context (position/lens/ranker) is the opportunity denominator: tap
 * rates without exposure counts let the feed manufacture taste ("show more X
 * → more taps on X"). Wildcard impressions AND taps both record — a wildcard
 * tap is exploration evidence, not taste confirmation.
 */
export const userListingStates = pgTable("user_listing_state", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),

  // Exposure milestones — "the user had this chance" (the denominator).
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  seenCount: integer("seen_count").notNull().default(0),
  seenMs: integer("seen_ms").notNull().default(0),

  // Interaction milestones — cumulative, a later write never erases an earlier one.
  openedAt: timestamp("opened_at", { withTimezone: true }),
  savedAt: timestamp("saved_at", { withTimezone: true }),
  unsavedAt: timestamp("unsaved_at", { withTimezone: true }),
  passedAt: timestamp("passed_at", { withTimezone: true }),
  passReason: text("pass_reason", {
    enum: ["not_my_style", "too_far_or_heavy", "bad_condition", "already_have", "lacks_context", "other"]
  }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),

  // System overlay — demotion, never deletion (passed items sink, stay, re-climb).
  suppressedAt: timestamp("suppressed_at", { withTimezone: true }),
  suppressedReason: text("suppressed_reason"),

  // Serving context — what was shown, from where, under which ranker.
  lastServedAt: timestamp("last_served_at", { withTimezone: true }),
  lastServedPosition: integer("last_served_position"),
  lastServedLens: text("last_served_lens", { enum: ["fresh", "for_you"] }),
  lastServedRanker: text("last_served_ranker"),
  wildcardImpressions: integer("wildcard_impressions").notNull().default(0),
  wildcardTaps: integer("wildcard_taps").notNull().default(0)
}, (table) => [
  primaryKey({ columns: [table.userId, table.listingId] }),
  index("user_listing_state_listing_idx").on(table.listingId),
  index("user_listing_state_user_served_idx").on(table.userId, table.lastServedAt)
]);

export const feedTables = { userListingStates };
