import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Image, Linking, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import Animated, { FadeInDown } from "react-native-reanimated";
import { observe } from "@legendapp/state";
import { useValue } from "@legendapp/state/react";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import type { LegendListRef } from "@legendapp/list/react-native";
import { Link, Stack, useRouter } from "expo-router";
import { fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens, shadowInkToken } from "@hoardr/brand";
import { Chip, KeeperCard, useColorTokens } from "@hoardr/ui";
import { claimListing, photoUrl, sendFeedInteraction, sendFeedSeen, undoFeedInteraction, type ListingWithPhotos } from "@/lib/api";
import { feedCardReactions$, popTossedHold, setFeedCardPhase, tossedHold$ } from "@/lib/feed-reactions";
import { readApproximateArea } from "@/lib/device-location";
import { useAuthSession } from "@/lib/auth-session";
import { externalListingMetadata, externalSourceLabel } from "@/lib/listing-source";
import { findsFeed$, refreshFinds, applyPendingFinds, filteredListings, filteredShelves } from "@/lib/finds-feed";
import { StrictnessDial } from "@/components/finds/StrictnessDial";
import { FeedReactionBar, TossableFeedCard } from "@/components/finds/FeedCardReactions";
import { STRICTNESS_TIERS } from "@/components/finds/strictness-tiers";
import { shareListing } from "@/lib/share-listing";
import { ErrorText } from "@/components/ui/Controls";
import { NativeEmptyState } from "@/components/ui/NativeEmptyState";
import { ShareListingButton } from "@/components/layout/ShareListingButton";

const categoryChips = [
  { key: "furniture", label: "Furniture" },
  { key: "home_goods", label: "Home" },
  { key: "baby_kids", label: "Baby" },
  { key: "electronics", label: "Electronics" },
  { key: "outdoor", label: "Outdoor" },
  { key: "appliance", label: "Appliances" },
  { key: "materials", label: "Materials" }
] as const;

const distanceChips = [
  { km: 5, label: "< 5 km" },
  { km: 15, label: "< 15 km" }
] as const;

// Tier-1.5 desire lenses — server-side shelf filters over the Taste Curator's
// mirrored attrs (SERENDIPITY v2 editorial shelves). Single-select: tapping
// the active lens clears it.
const desireChips = [
  { key: "deals", label: "Deals" },
  { key: "brands", label: "Name brands" },
  { key: "fixers", label: "Fixer-uppers" },
  { key: "weird", label: "Weird" }
] as const;

// Sentinel rows that carry the rail inside the list. Two tiers, X-style:
// the lens tabs scroll away with content so scrolling down reclaims the
// whole rail; the chips + counter stay docked as sticky item 1. Keeping it
// all in-scroll also means pull-to-refresh drags the rail down naturally.
const TABS = "__tabs__" as const;
const CHROME = "__chrome__" as const;
// String rows double as section headers: sentinels TABS/CHROME, shelf rows
// are `shelf:<id>:<title>` (title is server-owned copy).
type FeedRow = ListingWithPhotos | string;

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const colorTokens = useColorTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label} filter`}
      onPress={onPress}
      style={[
        styles.filterChip,
        {
          borderColor: active ? colorTokens.brandOrange : colorTokens.borderSubtle,
          backgroundColor: active ? colorTokens.surfaceRaised : "transparent"
        }
      ]}
    >
      <Text style={[styles.filterChipLabel, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The lens tabs — X-style text tabs with an accent bar under the active
 * label. This row is NOT sticky: it scrolls away with the feed so scrolling
 * down hides the menu tabs and gives the whole viewport back to keepers. */
function LensTabs() {
  const colorTokens = useColorTokens();
  const lens = useValue(findsFeed$.lens);
  return (
    <View style={styles.lensRow}>
      {(["shelves", "fresh", "for_you"] as const).map((key) => {
        const active = lens === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={key === "shelves" ? "Shelves front page" : key === "fresh" ? "Fresh lens" : "For you lens"}
            onPress={() => findsFeed$.lens.set(key)}
            style={styles.lensTab}
          >
            <Text style={[styles.lensLabel, { color: active ? colorTokens.ink : colorTokens.inkMuted, fontWeight: active ? "800" : "600" }]}>
              {key === "shelves" ? "Shelves" : key === "fresh" ? "Fresh" : "For you"}
            </Text>
            <View style={[styles.lensBar, { backgroundColor: active ? colorTokens.brandOrange : "transparent" }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Docked filter rail — chips + keeper count stick under the nav bar when
 * the tabs have scrolled away. Opaque surface + hairline divider since
 * cards slide beneath it. useValue per atom keeps chip taps re-rendering
 * this block alone, never the screen. */
function FeedChrome({ onApplyPending }: { onApplyPending: () => void }) {
  const colorTokens = useColorTokens();
  const categoryGroup = useValue(findsFeed$.categoryGroup);
  const desireLens = useValue(findsFeed$.desireLens);
  const fitsCar = useValue(findsFeed$.fitsCar);
  const maxDistanceKm = useValue(findsFeed$.maxDistanceKm);
  const isLoading = useValue(findsFeed$.loading);
  const error = useValue(findsFeed$.error);
  // Warm-painted rows mean a failed refresh is quiet staleness, not error
  // theater — the banner and spinner only appear when nothing can render.
  const hasListings = useValue(findsFeed$.listings).length > 0;
  const strictness = useValue(findsFeed$.strictness);
  // On the shelves layout the counter covers shelf items + chronicle, not
  // the chronicle alone — "N verified keepers" must mean the whole page.
  const count = useValue(filteredListings).length
    + useValue(filteredShelves).reduce((total, shelf) => total + shelf.items.length, 0);
  // The dial row stays expanded while a non-Chill tier is remembered from a
  // previous session — the user should see *why* the feed is already filtered.
  const [dialOpen, setDialOpen] = useState(strictness !== 0);
  // The list pads every row 20px, so the rail breaks out with negative
  // margins — the opaque surface + hairline divider must cover the full
  // width because cards slide beneath them — then re-insets its content.
  // Chips break out a second time so they scroll flush to the screen edge.
  return (
    <View
      style={[
        styles.chrome,
        { backgroundColor: colorTokens.background, borderBottomColor: colorTokens.borderSubtle }
      ]}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentInsetAdjustmentBehavior="never" style={styles.chipsScroll} contentContainerStyle={styles.chipsContent}>
        <FilterChip label="All" active={!categoryGroup} onPress={() => findsFeed$.categoryGroup.set(undefined)} />
        {categoryChips.map((chip) => (
          <FilterChip key={chip.key} label={chip.label} active={categoryGroup === chip.key} onPress={() => findsFeed$.categoryGroup.set(categoryGroup === chip.key ? undefined : chip.key)} />
        ))}
        <FilterChip label="Fits my car" active={fitsCar} onPress={() => findsFeed$.fitsCar.set(!fitsCar)} />
        {distanceChips.map((chip) => (
          <FilterChip
            key={chip.km}
            label={chip.label}
            active={maxDistanceKm === chip.km}
            onPress={() => findsFeed$.maxDistanceKm.set(maxDistanceKm === chip.km ? undefined : chip.km)}
          />
        ))}
        {desireChips.map((chip) => (
          <FilterChip
            key={chip.key}
            label={chip.label}
            active={desireLens === chip.key}
            onPress={() => findsFeed$.desireLens.set(desireLens === chip.key ? undefined : chip.key)}
          />
        ))}
        <FilterChip
          label={`Strictness · ${STRICTNESS_TIERS[strictness].name}`}
          active={dialOpen || strictness !== 0}
          onPress={() => setDialOpen((open) => !open)}
        />
      </ScrollView>

      {dialOpen ? <StrictnessDial /> : null}

      <Text style={[styles.counter, { color: colorTokens.scanCyan }]}>
        {isLoading
          ? "scanning the pile…"
          : strictness === 0
            ? `${count} verified keeper${count === 1 ? "" : "s"} · junk already filtered`
            : `${count} verified keeper${count === 1 ? "" : "s"} at ${STRICTNESS_TIERS[strictness].name}`}
      </Text>

      {error && !hasListings ? <ErrorText>{error}</ErrorText> : null}
      {isLoading && !hasListings ? <ActivityIndicator color={colorTokens.freeGreen} /> : null}

      {/* The pill anchors to the docked rail itself (sticky containers are
          elevated and unclipped), so it hangs just under the rail whether
          the tabs are scrolled away or not — X's pill placement. */}
      <PendingKeepersPill onApply={onApplyPending} />
    </View>
  );
}

/** X-style "new posts" pill: keepers staged by a background refresh surface as
 * a chip with photo previews instead of silently swapping the list under the
 * user's thumb. Tap applies the staged set + scrolls to top. */
function PendingKeepersPill({ onApply }: { onApply: () => void }) {
  const colorTokens = useColorTokens();
  const pending = useValue(findsFeed$.pending);
  const listings = useValue(findsFeed$.listings);
  const known = new Set(listings.map((listing) => listing.id));
  const fresh = pending.filter((listing) => !known.has(listing.id));
  if (fresh.length === 0) return null;
  const thumbs = fresh
    .map((listing) => photoUrl(listing.photos?.[0], "thumb"))
    .filter((url): url is string => Boolean(url))
    .slice(0, 3);
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      style={styles.pillWrap}
    >
      <Pressable
        onPress={onApply}
        accessibilityRole="button"
        accessibilityLabel={`${fresh.length} new keeper${fresh.length === 1 ? "" : "s"}, tap to show`}
        pressScale={motionTokens.pressedScaleCard}
        style={[styles.pill, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderStrong }]}
      >
        <Text style={[styles.pillArrow, { color: colorTokens.scanCyan }]}>↑</Text>
        {thumbs.length > 0 ? (
          <View style={styles.pillThumbs}>
            {thumbs.map((url, index) => (
              <Image
                key={url}
                source={{ uri: url }}
                accessibilityElementsHidden
                style={[styles.pillThumb, { borderColor: colorTokens.surfaceRaised, marginLeft: index === 0 ? 0 : -7 }]}
              />
            ))}
          </View>
        ) : null}
        <Text style={[styles.counter, { color: colorTokens.scanCyan }]}>
          {fresh.length} new keeper{fresh.length === 1 ? "" : "s"}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** Tab 1 — Finds. Human-led browsing over judge-verified keepers: lens toggle,
 * catalog-spine filter chips, distance filters against the device area, and
 * the docked agent bar for agent search + snap-to-give. The feed only ever
 * shows keepers — the sift happens server-side in browseLocalInventory. */
export default function FindsPage() {
  const colorTokens = useColorTokens();
  const router = useRouter();
  // The only subscriptions this component needs: rows for the list, and the
  // loading flag for pull-to-refresh. Filter atoms are subscribed inside
  // FeedChrome so chip taps re-render that block, not this screen.
  // filteredListings tracks listings + strictness together: dragging the
  // dial re-derives the rows per snap tick — a pure view filter, no fetch.
  const listings = useValue(filteredListings);
  const shelves = useValue(filteredShelves);
  const unfilteredCount = useValue(findsFeed$.listings).length;
  const loading = useValue(findsFeed$.loading);
  const refreshing = useValue(findsFeed$.refreshing);
  const fetchError = useValue(findsFeed$.error);
  // Cards that left the feed (junked / reasoned pass) sit in the trash hold
  // for a few seconds — the pill is their receipt + undo, kept out of the
  // list so no in-list row fights the collapse for the slot.
  const tossedHold = useValue(tossedHold$);
  // Shelf composition arrives pre-claimed server-side; the client only
  // interleaves header rows (shelf:<id>:<title>) between the sections and
  // the leftover chronicle. String rows were already the sentinel pattern
  // (TABS/CHROME), so headers ride the same keyExtractor/getItemType path.
  const rows = useMemo<FeedRow[]>(() => {
    const head: FeedRow[] = [TABS, CHROME];
    if (shelves.length === 0) return [...head, ...listings];
    const out = [...head];
    const claimed = new Set<string>();
    for (const shelf of shelves) {
      out.push(`shelf:${shelf.id}:${shelf.title}`);
      for (const item of shelf.items) {
        if (claimed.has(item.id)) continue; // shelves compose server-side but never trust a key
        claimed.add(item.id);
        out.push(item);
      }
    }
    // Chronicle = whatever the shelves didn't claim — filter overlap so a
    // listing can never key-collide between a shelf and the tail.
    const tail = listings.filter((listing) => !claimed.has(listing.id));
    if (tail.length > 0) out.push("shelf:chronicle:Everything else", ...tail);
    return out;
  }, [listings, shelves]);
  const [query, setQuery] = useState("");
  const listRef = useRef<LegendListRef | null>(null);
  const { user } = useAuthSession();
  const accountInitial = (user?.name ?? user?.email ?? "?").trim().charAt(0).toUpperCase();

  // Device area powers the distance chips; denied access silently degrades
  // the chips to no-ops rather than blocking the feed.
  useEffect(() => {
    readApproximateArea()
      .then((deviceArea) => {
        if (typeof deviceArea.latitude === "number" && typeof deviceArea.longitude === "number") {
          findsFeed$.area.set({ latitude: deviceArea.latitude, longitude: deviceArea.longitude });
        }
      })
      .catch(() => undefined);
  }, []);

  // One observe() owns the refetch: it tracks every filter atom, so a chip
  // tap, lens switch, or late-arriving device area re-fires the feed with no
  // useMemo → useCallback → useEffect dependency chain to keep honest.
  useEffect(() => observe(() => {
    findsFeed$.lens.get();
    findsFeed$.categoryGroup.get();
    findsFeed$.desireLens.get();
    findsFeed$.fitsCar.get();
    findsFeed$.maxDistanceKm.get();
    findsFeed$.area.get();
    void refreshFinds();
  }), []);

  const refresh = () => {
    findsFeed$.refreshing.set(true);
    // A deliberate pull refreshes the whole feed machine — the sibling
    // lenses warm silently behind the visible fetch.
    void refreshFinds(query || undefined, { refreshSiblings: true });
  };

  // Returning to the app is a "new keepers may have landed" moment. Stage the
  // result behind the pill instead of replacing the list under the user's
  // thumb — the same reason X's feed chips new posts rather than injecting.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshFinds(undefined, { stage: true });
    });
    return () => subscription.remove();
  }, []);

  const applyNewKeepers = () => {
    applyPendingFinds();
    void listRef.current?.scrollToOffset({ offset: -1, animated: true });
  };

  const openHoardr = () => router.push({ pathname: "/hoardr", params: { kind: "general" } });
  const openGive = () => router.push("/give");

  /* Opportunity denominators (plan 21 §3): a card that reached the viewport
   * gets a `seen` event — never a fold, just the chance the user had. Events
   * buffer in refs and flush on a 2.5s cadence (plus unmount) so scroll
   * bursts batch into one POST; each listing id reports once per session. */
  const seenOnceRef = useRef(new Set<string>());
  const pendingSeenRef = useRef<{ listingId: string; servedPosition: number; lens: string; ranker?: string; wildcard?: boolean }[]>([]);
  const seenFlushRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flushSeen = useCallback(() => {
    if (seenFlushRef.current !== undefined) { clearTimeout(seenFlushRef.current); seenFlushRef.current = undefined; }
    const batch = pendingSeenRef.current;
    pendingSeenRef.current = [];
    if (batch.length > 0) void sendFeedSeen(batch).catch(() => undefined);
  }, []);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: Array<{ item: FeedRow | null; index: number | null }> }) => {
    const ranker = findsFeed$.rankerVersion.peek();
    for (const token of viewableItems) {
      const item = token.item;
      if (!item || typeof item === "string" || seenOnceRef.current.has(item.id)) continue;
      seenOnceRef.current.add(item.id);
      pendingSeenRef.current.push({
        listingId: item.id,
        servedPosition: token.index ?? 0,
        lens: findsFeed$.lens.peek(),
        ...(ranker ? { ranker } : {}),
        ...(item.feedRank?.wildcard ? { wildcard: true } : {})
      });
    }
    if (pendingSeenRef.current.length > 0 && seenFlushRef.current === undefined) {
      seenFlushRef.current = setTimeout(flushSeen, 2500);
    }
  }, [flushSeen]);
  useEffect(() => () => flushSeen(), [flushSeen]);

  // Context-menu quick claim: reserves straight from the feed and drops into
  // pickup coordination; any failure falls back to the detail screen, which
  // surfaces claim errors inline.
  const claimFromCard = async (listing: ListingWithPhotos) => {
    try {
      const result = await claimListing(listing.id);
      // The +6 fold, category saturation, and owns inference (verified
      // requires) — the strongest single signal the feed vocabulary has.
      void sendFeedInteraction({ listingId: listing.id, kind: "claim" }).catch(() => undefined);
      router.push({ pathname: "/exchange/[claimId]", params: { claimId: result.claim.id } });
    } catch {
      router.push({ pathname: "/listing/[id]", params: { id: listing.id } });
    }
  };

  return (
    // No backgroundColor on this root wrapper on purpose: a bg-colored View
    // cannot be flattened by RN, so the ScrollView stops being the screen's
    // first native child and UIKit drops nav-bar scroll tracking — the search
    // bar never rolls up. The Stack's contentStyle already paints this color.
    <View style={styles.flex}>
      <Stack.SearchBar
        placement="automatic"
        placeholder="Search free finds"
        onChangeText={(event) => setQuery(event.nativeEvent.text)}
        onSearchButtonPress={refresh}
        onCancelButtonPress={() => {
          setQuery("");
          findsFeed$.loading.set(true);
          void refreshFinds();
        }}
      />
      {/* Monogram avatar top-left, X-style: one tap to the account surface
          without burying profile in the Settings tab. */}
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <Pressable
            onPress={() => router.navigate("/settings")}
            accessibilityRole="button"
            accessibilityLabel="Your account"
            style={[styles.avatar, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderSubtle }]}
          >
            <Text style={[styles.avatarText, { color: colorTokens.ink }]}>
              {accountInitial}
            </Text>
          </Pressable>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={openGive}>+ Give</Stack.Toolbar.Button>
      </Stack.Toolbar>

      {/* The rail lives inside the list as sticky item 1 (see CHROME) — X's
          pinned For you / Following rail. Keeping it in-scroll also means
          pull-to-refresh drags it down and the spinner lands above it. */}
      <View style={styles.flex}>
        <AnimatedLegendList<FeedRow>
          ref={listRef}
          data={rows}
          keyExtractor={(row) => (typeof row === "string" ? row : row.id)}
          getItemType={(row) => (row === TABS ? "tabs" : row === CHROME ? "chrome" : typeof row === "string" ? "shelfHeader" : "listing")}
          stickyHeaderIndices={[1]}
          renderScrollComponent={(props) => <Animated.ScrollView {...props} />}
          recycleItems={false}
          estimatedItemSize={420}
          // Strictness filtering removes rows possibly above the user's scroll
          // position — anchor the viewport so the card under their thumb stays.
          // (Bisected and exonerated: the roll-up killer was the bg-colored
          // root wrapper defeating view flattening, not this prop.)
          maintainVisibleContentPosition
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={{ itemVisiblePercentThreshold: 50, minimumViewTime: 800 }}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={({ leadingItem }) => (typeof leadingItem === "string" ? null : <View style={styles.separator} />)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colorTokens.freeGreen} />}
          ListFooterComponent={
            !loading && !fetchError && listings.length === 0 && shelves.length === 0 ? (
              unfilteredCount > 0 ? (
                <NativeEmptyState
                  title="Nothing that strict right now."
                  description="Ease the dial back toward Chill — honest strictness shrinks the pile."
                  systemImage="slider.horizontal.3"
                />
              ) : (
                <NativeEmptyState
                  title="No keepers under these filters."
                  description="Loosen a chip, widen the distance, or ask Hoardr to watch for it instead."
                  systemImage="magnifyingglass"
                  actionLabel="Ask Hoardr"
                  onAction={openHoardr}
                />
              )
            ) : null
          }
          renderItem={({ item: row }) => {
            if (row === TABS) return <LensTabs />;
            if (row === CHROME) return <FeedChrome onApplyPending={applyNewKeepers} />;
            if (typeof row === "string") {
              // Shelf header — `shelf:<id>:<title>`; the title is server-owned
              // copy so shelf naming iterates without a client release.
              const title = row.slice(row.indexOf(":", 6) + 1);
              return (
                <View style={styles.shelfHeader}>
                  <Text style={[styles.shelfHeaderTitle, { color: colorTokens.ink }]}>{title}</Text>
                </View>
              );
            }
            const listing = row;
            // Prefer the judge's catalog label — the raw `category` is an
            // ingest-time keyword guess and lies (a motorcycle's "the bike"
            // description lands it in baby-kids).
            const catalogLabel = listing.catalogProjection?.subcategory ?? listing.catalogProjection?.canonicalCategory;
            const meta = [externalSourceLabel(listing), listing.neighborhood, catalogLabel?.replaceAll("_", " ") ?? listing.category, `qty ${listing.quantityRemaining}`].filter(Boolean).join(" · ");
            // Slice 1 desire rendering: the Curator's cover pick and hook when
            // the listing was swept — raw photo[0]/title fallback otherwise.
            const heroIndex = typeof listing.desire?.heroPhotoIndex === "number"
              && listing.desire.heroPhotoIndex >= 0
              && listing.desire.heroPhotoIndex < (listing.photos?.length ?? 0)
              ? listing.desire.heroPhotoIndex : 0;
            const firstPhoto = photoUrl(listing.photos?.[heroIndex], "card");
            const headline = listing.desire?.pickerHook || listing.title;
            const desireMeta = [
              listing.desire?.brand ?? undefined,
              listing.desire?.craftTier && listing.desire.craftTier !== "not_applicable"
                ? listing.desire.craftTier.replaceAll("_", " ") : undefined
            ].filter(Boolean).join(" · ");
            const external = externalListingMetadata(listing);
            return (
              <TossableFeedCard listing={listing}>
                <Link href={{ pathname: "/listing/[id]", params: { id: listing.id } }} asChild>
                  <Link.Trigger>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${listing.title}, free. ${meta}`}
                      accessibilityHint="Opens the listing details"
                      onPressIn={() => {
                        // Warm the detail variant while the push animates — the
                        // detail screen shows the card variant underneath until
                        // this lands, so press-in gives the fetch a head start.
                        const full = photoUrl(listing.photos?.[0], "full");
                        if (full) void Image.prefetch(full).catch(() => undefined);
                      }}
                      onPress={() => void sendFeedInteraction({
                        listingId: listing.id,
                        kind: "open",
                        ...(listing.feedRank?.wildcard ? { wildcard: true } : {})
                      }).catch(() => undefined)}
                      pressScale={motionTokens.pressedScaleCard}
                    >
                      <KeeperCard tone="surface" padding={4}>
                        <View style={styles.cardBody}>
                          {firstPhoto ? (
                            <Image
                              source={{ uri: firstPhoto }}
                              accessibilityLabel={`Photo of ${listing.title}`}
                              style={[styles.cardPhoto, { backgroundColor: listing.photos?.[0]?.dominantHex ?? colorTokens.surfaceRaised }]}
                              resizeMode="cover"
                            />
                          ) : null}
                          <View style={styles.cardTitleRow}>
                            <Text style={[styles.cardTitle, { color: colorTokens.ink }]}>{headline}</Text>
                            <View style={styles.cardActions}>
                              {listing.feedRank?.wildcard ? (
                                <Text
                                  accessibilityLabel="Wildcard pick"
                                  style={[styles.wildcardMark, { color: colorTokens.inkMuted }]}
                                >🦝</Text>
                              ) : null}
                              <Chip label="free" tone="free" />
                              <ShareListingButton id={listing.id} title={listing.title} />
                            </View>
                          </View>
                          {(listing.desire?.whyNotable || listing.description) ? (
                            <Text numberOfLines={2} style={[styles.cardDesc, { color: colorTokens.inkMuted }]}>
                              {listing.desire?.whyNotable || listing.description}
                            </Text>
                          ) : null}
                          <Text style={[styles.cardMeta, { color: colorTokens.scanCyan }]}>
                            {desireMeta ? `${desireMeta} · ${meta}` : meta}
                          </Text>
                          <FeedReactionBar />
                        </View>
                      </KeeperCard>
                    </Pressable>
                  </Link.Trigger>
                  <Link.Preview />
                  <Link.Menu>
                    {external ? (
                      external.sourceUrl ? (
                        <Link.MenuAction
                          title="Open original listing"
                          icon="arrow.up.right.square"
                          onPress={() => void Linking.openURL(external.sourceUrl!)}
                        />
                      ) : null
                    ) : (
                      <Link.MenuAction
                        title="Claim this find"
                        icon="hand.raised"
                        onPress={() => void claimFromCard(listing)}
                      />
                    )}
                    <Link.MenuAction
                      title="Share this find"
                      icon="square.and.arrow.up"
                      onPress={() => void shareListing({ id: listing.id, title: listing.title })}
                    />
                  </Link.Menu>
                </Link>
              </TossableFeedCard>
            );
          }}
        />

        {/* Trash hold — recently tossed cards linger here briefly with undo,
          rather than holding a receipt row open in the list. */}
        {tossedHold.length > 0 ? (
          <View style={[styles.trashHold, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderStrong }]}>
            <Text style={[styles.trashLabel, { color: colorTokens.inkMuted }]} numberOfLines={1}>
              🗑 {tossedHold[tossedHold.length - 1].label}{tossedHold.length > 1 ? `  +${tossedHold.length - 1}` : ""}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Undo toss"
              onPress={() => {
                const top = tossedHold[tossedHold.length - 1];
                popTossedHold(top.id);
                if (feedCardReactions$[top.id].written.peek() === true) {
                  void undoFeedInteraction(top.id).catch(() => undefined);
                }
                setFeedCardPhase(top.id, "card");
              }}
            >
              <Text style={[styles.trashUndo, { color: colorTokens.scanCyan }]}>undo</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Docked agent bar — agent search and snap-to-give live one tap away
          from browsing, without turning the feed into a chat window. */}
        <View style={[styles.hoardrBar, { backgroundColor: colorTokens.surfaceRaised, borderColor: colorTokens.borderStrong }]}>
          <Pressable
            onPress={openGive}
            accessibilityRole="button"
            accessibilityLabel="Snap photos to give something away"
            style={[styles.snapButton, { backgroundColor: colorTokens.surface }]}
          >
            <Text style={styles.snapGlyph}>📷</Text>
          </Pressable>
          <Pressable onPress={openHoardr} accessibilityRole="button" accessibilityLabel="Ask Hoardr" style={styles.hoardrPrompt}>
            <Text style={[styles.hoardrPromptText, { color: colorTokens.inkMuted }]}>
              Ask Hoardr or snap to give…
            </Text>
          </Pressable>
          <Pressable onPress={openHoardr} accessibilityRole="button" accessibilityLabel="Open Hoardr">
            <Text style={[styles.hoardrArrow, { color: colorTokens.scanCyan }]}>↑</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  filterChip: {
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 12,
    minHeight: 34,
    justifyContent: "center",
    borderWidth: 1
  },
  filterChipLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  lensRow: { flexDirection: "row", maxWidth: 760, width: "100%", alignSelf: "center" },
  lensTab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
  lensLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.label.size
  },
  lensBar: { marginTop: rhythmTokens.titleToBody, height: 3, width: 48, borderRadius: radiusTokens.control },
  chrome: {
    marginHorizontal: -20,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 10,
    gap: rhythmTokens.rowGap,
    borderBottomWidth: StyleSheet.hairlineWidth
  },
  chipsScroll: { marginHorizontal: -20 },
  chipsContent: { gap: rhythmTokens.markerGap, paddingHorizontal: 20 },
  counter: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontVariant: ["tabular-nums"]
  },
  pillWrap: { position: "absolute", top: "100%", marginTop: rhythmTokens.markerGap, alignSelf: "center", zIndex: 5 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: rhythmTokens.markerGap,
    minHeight: 36,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: radiusTokens.chip,
    borderWidth: 1,
    boxShadow: motionTokens.shadowPill
  },
  pillArrow: { fontSize: typeScaleTokens.body.size, fontWeight: "800" },
  pillThumbs: { flexDirection: "row", alignItems: "center" },
  pillThumb: { width: 22, height: 22, borderRadius: radiusTokens.chip, borderWidth: 1.5 },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: radiusTokens.chip,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1
  },
  avatarText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontWeight: "800",
    fontSize: typeScaleTokens.label.size
  },
  listContent: { padding: 20, paddingTop: 4, paddingBottom: 96, maxWidth: 760, width: "100%", alignSelf: "center" },
  shelfHeader: { paddingTop: rhythmTokens.rowGap, paddingBottom: 2 },
  shelfHeaderTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.title.size,
    lineHeight: typeScaleTokens.title.lineHeight,
    fontWeight: "800"
  },
  separator: { height: rhythmTokens.itemGap },
  cardBody: { gap: rhythmTokens.cardGap },
  cardPhoto: { width: "100%", aspectRatio: 4 / 3, borderRadius: radiusTokens.control },
  cardTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: rhythmTokens.cardGap },
  cardTitle: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.headline.size,
    lineHeight: typeScaleTokens.headline.lineHeight,
    fontWeight: "700",
    flex: 1
  },
  cardActions: { flexDirection: "row", alignItems: "center", gap: rhythmTokens.markerGap },
  wildcardMark: { fontSize: 16 /* tokens:allow — emoji glyph sizing, not type-scale text */ },
  cardDesc: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size,
    lineHeight: typeScaleTokens.body.lineHeight
  },
  cardMeta: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  trashHold: {
    position: "absolute",
    left: 16,
    bottom: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: rhythmTokens.rowGap,
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: "70%",
    shadowColor: shadowInkToken,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 }
  },
  trashLabel: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight,
    flexShrink: 1
  },
  trashUndo: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    lineHeight: typeScaleTokens.caption.lineHeight
  },
  hoardrBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: rhythmTokens.rowGap,
    borderWidth: 1,
    borderRadius: radiusTokens.chip,
    paddingLeft: 8,
    paddingRight: 16,
    minHeight: 52,
    shadowColor: shadowInkToken,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }
  },
  snapButton: {
    width: 44,
    height: 44,
    borderRadius: radiusTokens.chip,
    alignItems: "center",
    justifyContent: "center"
  },
  snapGlyph: { fontSize: typeScaleTokens.headline.size },
  hoardrPrompt: { flex: 1, minHeight: 44, justifyContent: "center" },
  hoardrPromptText: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.body.size
  },
  hoardrArrow: { fontSize: typeScaleTokens.headline.size, fontWeight: "800" }
});
