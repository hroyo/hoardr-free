import { describe, expect, it } from "vitest";
import { composeShelves, SHELF_MIN_ITEMS, SHELF_MAX_ITEMS, type ShelfCandidate } from "./shelves.js";

const row = (id: string, desire: Record<string, unknown> = {}, createdAt = "2026-12-15T12:00:00Z"): ShelfCandidate => ({
  id,
  createdAt,
  desire
});

const ids = (shelves: ReturnType<typeof composeShelves>, id: string) =>
  shelves.shelves.find((shelf) => shelf.id === id)?.items.map((item) => item.id);

describe("composeShelves", () => {
  it("claims each listing once — shelf items never repeat in the chronicle", () => {
    const pool = [
      row("a", { dealShock: 3 }),
      row("b", { dealShock: 2, brand: "Herman Miller" }),
      row("c", { scrollStopper: 3 }),
      row("d", {}),
      row("e", {}),
      row("f", {})
    ];
    const { shelves, chronicle } = composeShelves(pool);
    const claimed = new Set(shelves.flatMap((shelf) => shelf.items.map((item) => item.id)));
    for (const id of claimed) expect(chronicle.some((item) => item.id === id)).toBe(false);
    // just_dropped claims the first SHELF_MAX(=6)-ish newest — with 6 rows
    // everything lands there, and the specialty shelves starve.
    expect(ids({ shelves, chronicle }, "just_dropped")).toHaveLength(6);
  });

  it("just_dropped is literal recency, not pool order", () => {
    const pool = [
      row("old-but-hot", { dealShock: 3 }, "2026-12-10T00:00:00Z"),
      row("new-plain-a", {}, "2026-12-15T11:00:00Z"),
      row("new-plain-b", {}, "2026-12-15T10:00:00Z"),
      row("new-plain-c", {}, "2026-12-15T09:00:00Z"),
      row("filler1", {}, "2026-12-01T00:00:00Z"),
      row("filler2", {}, "2026-12-01T01:00:00Z"),
      row("filler3", {}, "2026-12-01T02:00:00Z")
    ];
    const { shelves } = composeShelves(pool);
    expect(ids({ shelves, chronicle: [] }, "just_dropped")).toEqual([
      "new-plain-a", "new-plain-b", "new-plain-c", "old-but-hot", "filler3", "filler2"
    ]);
  });

  it("hides a shelf below its minimum rather than rendering it half-empty", () => {
    const pool = [
      row("deal", { dealShock: 3 }, "2026-12-01T00:00:00Z"),
      row("a", {}, "2026-12-14T00:00:00Z"),
      row("b", {}, "2026-12-14T01:00:00Z"),
      row("c", {}, "2026-12-14T02:00:00Z")
    ];
    const { shelves } = composeShelves(pool);
    // just_dropped claims a/b/c + deal (4 items, shows); deals shelf would
    // hold only `deal` — but just_dropped claimed it first, so it hides.
    expect(shelves.map((shelf) => shelf.id)).toEqual(["just_dropped"]);
    expect(SHELF_MIN_ITEMS).toBe(3);
  });

  it("specialty shelves claim post-just_dropped, capped at the rail max", () => {
    const pool = [
      // 6 fresh items for just_dropped (claims newest 6)…
      ...Array.from({ length: 6 }, (_, i) => row(`fresh${i}`, {}, `2026-12-15T1${i}:00:00Z`)),
      // …then 10 older deals — shelf caps at SHELF_MAX_ITEMS, rest chronicle.
      ...Array.from({ length: 10 }, (_, i) => row(`deal${i}`, { dealShock: 2 }, `2026-12-10T00:0${i}:00Z`))
    ];
    const { shelves, chronicle } = composeShelves(pool);
    expect(ids({ shelves, chronicle }, "deals")).toHaveLength(SHELF_MAX_ITEMS);
    expect(chronicle.filter((item) => item.id.startsWith("deal"))).toHaveLength(10 - SHELF_MAX_ITEMS);
  });

  it("empty pool composes to no shelves and an empty chronicle", () => {
    const { shelves, chronicle } = composeShelves([]);
    expect(shelves).toEqual([]);
    expect(chronicle).toEqual([]);
  });
});
