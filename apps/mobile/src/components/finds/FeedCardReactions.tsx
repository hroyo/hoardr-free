import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Pressable } from "@/components/ui/Pressable";
import { ScaledText as Text } from "@/components/ui/ScaledText";
import { useValue } from "@legendapp/state/react";
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming
} from "react-native-reanimated";
import { easingTokens, fontFamilyTokens, motionTokens, radiusTokens, rhythmTokens, typeScaleTokens } from "@hoardr/brand";
import { useColorTokens } from "@hoardr/ui";
import { undoFeedInteraction, type FeedPassReason, type ListingWithPhotos } from "@/lib/api";
import { removeFeedOutboxForListing, sendFeedInteractionOrQueue } from "@/lib/feed-outbox";
import { useAuthSession } from "@/lib/auth-session";
import { feedCardReactions$, popTossedHold, pushTossedHold, setFeedCardPhase } from "@/lib/feed-reactions";

/* The card-flying motif — same toss arc the onboarding pile and the marketing
 * machine use: rise on tossEase, drop on the gravity bezier, rotate while it
 * leaves. A whole feed card rotates much less than a pile card (≈420° there
 * reads as confetti at this size), so the spin stays a readable flick. */
const tossEase = Easing.bezier(0.23, 1, 0.32, 1);
const dropEase = Easing.bezier(0.55, 0, 0.85, 0.36);
/* Spin accelerates like a real throw — ease-IN on rotation (starts slow,
 * whips hard by mid-flight). tossEase on spin reads as an instant blur. */
const spinEase = Easing.in(Easing.cubic);
const TOSS_MS = 420;
const TOSS_RISE_MS = 150;

/* Wired semantics (plan 21 §5): 💎 save +3 / 🦝 steer_more +1 write on tap;
 * 👋 pass shows the reason strip under a SILENT_PASS_GRACE_MS deferral — a
 * reasoned tap folds its lesson immediately, expiry commits the milestone-only
 * silent pass; 💩 is pass+bad_condition (the condition lesson). Receipts are
 * the server's `appliedFolds` labels verbatim; undo is free pre-write and
 * calls /v1/feed/commands/undo after. */
const SILENT_PASS_GRACE_MS = 6000;

type ReactionTap = "save" | "steer_more" | "pass" | "junk";

const ReactionContext = createContext<{ react: (kind: ReactionTap) => void } | null>(null);

const REACTIONS: { key: ReactionTap; emoji: string; label: string; hint: string }[] = [
  { key: "save", emoji: "💎", label: "Keeper for me", hint: "Teaches your hoardr this is a gem" },
  { key: "steer_more", emoji: "🦝", label: "More like this", hint: "Nudges your hoardr toward this kind of find" },
  { key: "pass", emoji: "👋", label: "Not for me", hint: "Tosses the card; you can say why" },
  { key: "junk", emoji: "💩", label: "It's junk", hint: "Tosses the card as a bad-condition lesson" }
];

const PASS_CHIPS: { reason: FeedPassReason; label: string }[] = [
  { reason: "not_my_style", label: "not my style" },
  { reason: "too_far_or_heavy", label: "too far" },
  { reason: "bad_condition", label: "rough shape" },
  { reason: "already_have", label: "have one" }
];

/* Item-named lacks chips — verified requires tags ≥0.5 get a pictogram where
 * one reads instantly; anything else renders "no <tag>" verbatim (plan 21 §5:
 * chips mirror the requirement name, long-tail strings fall back generic). */
const REQUIRES_PICTOGRAMS: Record<string, string> = {
  fireplace: "🔥", dog: "🐕", truck: "🛻", car: "🚗", kiln: "🏺",
  piano: "🎹", boat_dock: "⚓", yard: "🌳", garage: "🏠", garden: "🌱"
};
const REQUIRES_FLOOR = 0.5;
function requiresChips(requires: Record<string, number> | undefined): { tag: string; label: string }[] {
  if (!requires) return [];
  return Object.entries(requires)
    .filter(([, prob]) => prob >= REQUIRES_FLOOR)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([tag]) => ({ tag, label: `${REQUIRES_PICTOGRAMS[tag] ?? ""} no ${tag.replaceAll("_", " ")}`.trim() }));
}

/** One 💎 glyph that rises off the card on a keeper tap — the FlyingCard
 *  rise at particle scale. Reduced motion skips the flight entirely. */
function GemParticle({ reduced }: { reduced: boolean }) {
  const translateY = useSharedValue(0);
  const translateX = useSharedValue(0);
  const rotate = useSharedValue(0);
  const scale = useSharedValue(1);
  const drift = useRef(Math.random() < 0.5 ? -18 : 18).current;

  if (!reduced) {
    translateY.set(withTiming(-150, { duration: 560, easing: tossEase }));
    translateX.set(withTiming(drift, { duration: 560, easing: Easing.linear }));
    rotate.set(withTiming(drift > 0 ? 16 : -16, { duration: 560, easing: tossEase }));
    scale.set(withDelay(380, withTiming(0, { duration: 200, easing: dropEase })));
  }
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { rotate: `${rotate.get()}deg` },
      { scale: scale.get() }
    ]
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.gemParticle, style]}>
      <Text style={styles.gemEmoji}>💎</Text>
    </Animated.View>
  );
}

/** The four-emoji reaction bar — "teach your hoardr" affordances that ride at
 *  the bottom of every feed card. 💎 keeper (save, +3) and 🦝 steer-more (+1,
 *  every tap) are the positives on the left; 👋 pass and 💩 junk are the toss
 *  gestures on the right. All four write to /v1/feed — the card's animation
 *  is the acknowledgment, not a separate toast. */
export function FeedReactionBar() {
  const ctx = useContext(ReactionContext);
  const colorTokens = useColorTokens();
  if (!ctx) return null;
  const [positives, tosses] = [REACTIONS.slice(0, 2), REACTIONS.slice(2)];
  const renderButton = (r: (typeof REACTIONS)[number]) => (
    <Pressable
      key={r.key}
      onPress={() => ctx.react(r.key)}
      accessibilityRole="button"
      accessibilityLabel={r.label}
      accessibilityHint={r.hint}
      pressScale={motionTokens.pressedScaleControl}
      style={styles.reactButton}
    >
      <Text style={styles.reactEmoji}>{r.emoji}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.bar, { borderTopColor: colorTokens.borderSubtle }]}>
      <View style={styles.barGroup}>{positives.map(renderButton)}</View>
      <View style={styles.barGroup}>{tosses.map(renderButton)}</View>
    </View>
  );
}

/** Wraps one feed card: owns the toss/flight animation, the card → strip →
 *  receipt slot machine, and the deferred silent-pass write. Strip and
 *  receipt live in the vacated slot — no modal, no scroll jump. */
export function TossableFeedCard({ listing, children }: { listing: ListingWithPhotos; children: ReactNode }) {
  const colorTokens = useColorTokens();
  const accountId = useAuthSession().user?.id;
  const { width: screenWidth } = useWindowDimensions();
  const reduced = useReducedMotion();
  const phase = useValue(feedCardReactions$[listing.id].phase) ?? "card";
  const folds = useValue(feedCardReactions$[listing.id].folds) ?? [];
  const written = useValue(feedCardReactions$[listing.id].written) === true;

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotate = useSharedValue(0);
  const flipX = useSharedValue(0);
  const flipY = useSharedValue(0);
  const opacity = useSharedValue(1);
  const popScale = useSharedValue(1);
  const wiggleX = useSharedValue(0);
  const busy = useSharedValue(false);
  /* Slot collapse — after the card leaves, its slot's height animates to 0 so
   * the feed below slides up instead of the strip teleporting in. -1 = auto
   * (no height constraint); measured once via onLayout on the card wrapper. */
  const collapseH = useSharedValue(-1);
  const [cardHeight, setCardHeight] = useState(0);
  /* LegendList measures each row's container via its own onLayout — no
   * manual setItemSize pushes (thonk's path): the container observes the
   * collapse drain natively, one measurement source, no stepped updates
   * re-triggering MVCP anchor corrections per frame. */

  const [gemBursts, setGemBursts] = useState(0);
  // Deferred silent-pass timer — carries the listing id in its closure, so a
  // recycled row still writes the right interaction. Cleared by a reasoned
  // tap or undo; deliberately not cleared on unmount (the toss already
  // happened — scrolling the strip away shouldn't forget it).
  const silentPassTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // LegendList recycles row views (recycleItems): a new listing.id landing on
  // a reused wrapper must start flat and visible — shared values persist
  // across the recycle, so reset them on every id change.
  const lastId = useRef(listing.id);
  useEffect(() => {
    if (lastId.current === listing.id) return;
    lastId.current = listing.id;
    translateX.set(0);
    translateY.set(0);
    rotate.set(0);
    flipX.set(0);
    flipY.set(0);
    wiggleX.set(0);
    opacity.set(1);
    popScale.set(1);
    busy.set(false);
    collapseH.set(-1);
    setGemBursts(0);
  }, [busy, collapseH, flipX, flipY, listing.id, opacity, popScale, rotate, translateX, translateY, wiggleX]);

  // Deterministic fling direction per listing — the pile scatters both ways.
  const direction = (listing.id.charCodeAt(0) + listing.id.charCodeAt(listing.id.length - 1)) % 2 === 0 ? -1 : 1;

  const land = useCallback((kind: "pass" | "junk") => {
    const id = listing.id;
    if (kind === "junk") {
      // 💩 already carries its reason — the row collapses to nothing and the
      // receipt + undo move to the trash hold instead of occupying the list.
      pushTossedHold(id, "it's junk");
      void sendFeedInteractionOrQueue({ kind: "pass", listingId: id, reason: "bad_condition" }, accountId)
        .then((folds) => {
          setFeedCardPhase(id, "gone", folds, true);
          const label = receiptText(folds);
          if (label) pushTossedHold(id, label);
        })
        .catch(() => {
          setFeedCardPhase(id, "gone", [{ kind: "fact", key: "offline", label: "couldn't reach your hoardr" }], false);
          pushTossedHold(id, "couldn't reach your hoardr");
        });
    } else {
      setFeedCardPhase(id, "strip");
      // Deferred silent pass: the grace window keeps the reason chips and a
      // free undo live; expiry commits "not this one" (milestone, no folds —
      // a pass without a reason is not a taste lesson).
      silentPassTimer.current = setTimeout(() => {
        silentPassTimer.current = undefined;
        const state = feedCardReactions$[id];
        if (state.phase.peek() !== "strip" || state.written.peek() === true) return;
        void sendFeedInteractionOrQueue({ kind: "pass", listingId: id }, accountId)
          .then(() => setFeedCardPhase(id, "strip", [], true))
          .catch(() => undefined);
      }, SILENT_PASS_GRACE_MS);
    }
    // The card's slot collapses while the strip slides in — the feed below
    // physically slides up into the vacated space rather than the strip
    // teleporting the row's height.
    if (cardHeight > 0) {
      collapseH.set(cardHeight);
      collapseH.set(withTiming(0, { duration: 240, easing: tossEase }));
    }
  }, [accountId, cardHeight, collapseH, listing.id]);

  const react = useCallback((kind: ReactionTap) => {
    if (kind === "save") {
      // 💎 keeper (+3 fold) — the pile's gem pop at card scale + a glyph
      // flight upward; the animation is the receipt, no strip for saves.
      void sendFeedInteractionOrQueue({ kind: "save", listingId: listing.id }, accountId).catch(() => undefined);
      popScale.set(withSequence(
        withTiming(1.05, { duration: 130, easing: tossEase }),
        withSpring(1, easingTokens.springGentle)
      ));
      if (!reduced) setGemBursts((n) => n + 1);
      return;
    }
    if (kind === "steer_more") {
      // 🦝 (+1 fold, every tap) — the hoardr takes note: a quick side-to-side
      // sniff of the card.
      void sendFeedInteractionOrQueue({ kind: "steer_more", listingId: listing.id }, accountId).catch(() => undefined);
      wiggleX.set(withSequence(
        withTiming(7, { duration: 70, easing: tossEase }),
        withTiming(-7, { duration: 95, easing: tossEase }),
        withTiming(4, { duration: 75, easing: tossEase }),
        withTiming(0, { duration: 90, easing: tossEase })
      ));
      return;
    }
    if (busy.get()) return;
    busy.set(true);
    const tossKind = kind === "junk" ? "junk" : "pass";
    if (reduced) {
      opacity.set(0);
      busy.set(false);
      land(tossKind);
      return;
    }
    if (kind === "junk") {
      /* 💩 — the video-game yeet: the card recedes to the horizon, not off an
       * edge. It climbs toward the upper frame (the vanishing point) while
       * barely drifting sideways, spins 4–8 revolutions on a violent ease-in
       * wind-up, and never stops shrinking — three-scale ramp so the
       * "smaller and smaller" recede reads the whole flight. Dies as a speck
       * INSIDE the frame. Jittered per tap — never the same clip. */
      const dir = Math.random() < 0.5 ? -1 : 1;
      const total = 420 + Math.round(Math.random() * 120);
      translateY.set(withTiming(-(150 + Math.random() * 100), { duration: total, easing: Easing.out(Easing.quad) }));
      translateX.set(withTiming(dir * screenWidth * (0.05 + Math.random() * 0.15), { duration: total, easing: Easing.out(Easing.quad) }));
      /* -dir: backspin — the card whips BACK over its leading edge like a
       * flicked frisbee, not topspin-rolling forward. */
      rotate.set(withTiming(-dir * (1440 + Math.random() * 1440), { duration: total, easing: spinEase }));
      /* Pitch tumble joins mid-flight — an immediate rotateX reads as the
       * card rotating in place before it ever leaves. */
      flipX.set(withDelay(Math.round(total * 0.35), withTiming(dir * (40 + Math.random() * 50), { duration: Math.round(total * 0.65), easing: spinEase })));
      popScale.set(withSequence(
        withTiming(0.35, { duration: Math.round(total * 0.4), easing: dropEase }),
        withTiming(0.05, { duration: Math.round(total * 0.35), easing: dropEase }),
        withTiming(0, { duration: Math.round(total * 0.25), easing: dropEase })
      ));
      // land early — the slot starts collapsing while the speck is dying, so
      // the feed's slide-up overlaps the vanish instead of following it.
      setTimeout(() => {
        busy.set(false);
        land("junk");
      }, total - 140);
      return;
    }
    translateX.set(withTiming(direction * screenWidth * 1.7, { duration: TOSS_MS, easing: Easing.linear }));
    translateY.set(withSequence(
      withTiming(-60, { duration: TOSS_RISE_MS, easing: tossEase }),
      withTiming(-25, { duration: TOSS_MS - TOSS_RISE_MS, easing: dropEase })
    ));
    rotate.set(withTiming(-direction * 110, { duration: TOSS_MS, easing: spinEase }));
    popScale.set(withSequence(
      withTiming(1.06, { duration: TOSS_RISE_MS, easing: tossEase }),
      withTiming(0.4, { duration: Math.round((TOSS_MS - TOSS_RISE_MS) * 0.5), easing: dropEase }),
      withTiming(0, { duration: Math.round((TOSS_MS - TOSS_RISE_MS) * 0.5), easing: dropEase })
    ));
    setTimeout(() => {
      busy.set(false);
      land(tossKind);
    }, TOSS_MS - 140);
  }, [accountId, busy, direction, flipX, flipY, land, opacity, popScale, reduced, rotate, screenWidth, translateX, translateY, wiggleX]);

  const pickReason = useCallback((reason: FeedPassReason, contextTag?: string) => {
    const id = listing.id;
    if (silentPassTimer.current !== undefined) { clearTimeout(silentPassTimer.current); silentPassTimer.current = undefined; }
    // Reasoned pass leaves the list entirely — the receipt + undo live in the
    // trash hold. Echo the chip label until the server's folds land.
    pushTossedHold(id, contextTag
      ? `no ${contextTag.replaceAll("_", " ")}`
      : (PASS_CHIPS.find((chip) => chip.reason === reason)?.label ?? reason));
    // Race: a silent write already in flight — reverse it so the reasoned
    // pass lands as the logged signal (milestone dedupe would swallow this).
    const rewrite = feedCardReactions$[id].written.peek() === true ? undoFeedInteraction(id).catch(() => undefined) : Promise.resolve([]);
    void rewrite
      .then(() => sendFeedInteractionOrQueue({ kind: "pass", listingId: id, reason, ...(contextTag ? { contextTag } : {}) }, accountId))
      .then((folds) => {
        setFeedCardPhase(id, "gone", folds, true);
        const label = receiptText(folds);
        if (label) pushTossedHold(id, label);
      })
      .catch(() => setFeedCardPhase(id, "strip")); // write failed — chips stay live
    setFeedCardPhase(id, "gone");
  }, [accountId, listing.id]);

  const restoreCard = useCallback(() => {
    // Card drifts back down into its slot.
    translateX.set(0);
    rotate.set(0);
    flipX.set(0);
    flipY.set(0);
    wiggleX.set(0);
    translateY.set(reduced ? 0 : -26);
    opacity.set(1); // may be 0 from a reduced-motion hide — restore instantly, never faded
    popScale.set(0.94);
    popScale.set(withSpring(1, easingTokens.springGentle));
    translateY.set(reduced ? 0 : withTiming(0, { duration: 240, easing: tossEase }));
    // Restore the slot's height with the card, then release to auto.
    if (cardHeight > 0) {
      collapseH.set(withTiming(cardHeight, { duration: 240, easing: tossEase }));
      setTimeout(() => collapseH.set(-1), 280);
    } else {
      collapseH.set(-1);
    }
    busy.set(false);
  }, [busy, cardHeight, collapseH, flipX, flipY, opacity, popScale, reduced, rotate, translateX, translateY, wiggleX]);

  /* Any transition back to "card" runs the drift-back — undo from the strip,
   * from the trash-hold pill, wherever the restore originates. */
  const prevPhase = useRef(phase);
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (phase === "card" && prev !== "card") restoreCard();
  }, [phase, restoreCard]);

  const undo = useCallback(() => {
    const id = listing.id;
    if (silentPassTimer.current !== undefined) { clearTimeout(silentPassTimer.current); silentPassTimer.current = undefined; }
    popTossedHold(id);
    // Undo of a not-yet-flushed write: drop the queued rows — the gesture
    // never reaches the server, so no reversal is owed.
    if (accountId) void removeFeedOutboxForListing(accountId, id).catch(() => undefined);
    // Pre-write undo is free (the silent pass never committed); post-write
    // asks the server to unlearn — the card drifts back either way.
    if (feedCardReactions$[id].written.peek() === true) {
      void undoFeedInteraction(id).catch(() => undefined);
    }
    setFeedCardPhase(id, "card"); // the phase watcher runs the drift-back
  }, [accountId, listing.id]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { perspective: 800 },
      { translateX: translateX.get() + wiggleX.get() },
      { translateY: translateY.get() },
      { rotateX: `${flipX.get()}deg` },
      { rotateY: `${flipY.get()}deg` },
      { rotateZ: `${rotate.get()}deg` },
      { scale: popScale.get() }
    ]
  }));

  /* The slot-collapse wrapper: -1 means auto height (normal card, and it must
   * stay overflow-free so a flying card can leave the row bounds). Once the
   * card lands off-screen the wrapper's height animates cardHeight → 0,
   * pulling the content below up into the vacated slot. */
  const collapseStyle = useAnimatedStyle(() => (
    collapseH.get() < 0 ? {} : { height: collapseH.get(), overflow: "hidden" }
  ));

  const stripSlide = reduced ? undefined : FadeInDown.duration(240).easing(tossEase);

  if (phase === "gone") {
    /* Terminal state: a deterministic zero-height row — the card's undo lives
     * in the trash hold, nothing renders in the list. */
    return <View style={{ height: 0 }} />;
  }

  if (phase === "strip") {
    return (
      <View>
        <Animated.View style={collapseStyle} />
        <Animated.View entering={stripSlide}>
          <View
            style={[styles.slotCard, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}
          >
            {written ? (
              <Text style={[styles.stripPassed, { color: colorTokens.inkMuted }]}>passed</Text>
            ) : (
              <>
                {/* requires chips first — "no fireplace" is a lacks_context fact,
                the strongest single-gesture signal the strip offers. */}
                {requiresChips(listing.requires).map((chip) => (
                  <Pressable
                    key={chip.tag}
                    onPress={() => pickReason("lacks_context", chip.tag)}
                    accessibilityRole="button"
                    accessibilityLabel={`Pass reason: I don't have ${chip.tag.replaceAll("_", " ")}`}
                    pressScale={motionTokens.pressedScaleControl}
                    style={[styles.stripChip, { borderColor: colorTokens.borderSubtle, backgroundColor: colorTokens.surfaceRaised }]}
                  >
                    <Text style={[styles.stripChipLabel, { color: colorTokens.ink }]}>{chip.label}</Text>
                  </Pressable>
                ))}
                {PASS_CHIPS.map((chip) => (
                  <Pressable
                    key={chip.reason}
                    onPress={() => pickReason(chip.reason)}
                    accessibilityRole="button"
                    accessibilityLabel={`Pass reason: ${chip.label}`}
                    pressScale={motionTokens.pressedScaleControl}
                    style={[styles.stripChip, { borderColor: colorTokens.borderSubtle, backgroundColor: colorTokens.surfaceRaised }]}
                  >
                    <Text style={[styles.stripChipLabel, { color: colorTokens.ink }]}>{chip.label}</Text>
                  </Pressable>
                ))}
              </>
            )}
            <Pressable onPress={undo} accessibilityRole="button" accessibilityLabel="Undo pass" pressScale={motionTokens.pressedScaleLink} style={styles.undoButton}>
              <Text style={[styles.undoLabel, { color: colorTokens.scanCyan }]}>undo</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    );
  }

  if (phase === "receipt") {
    return (
      <View>
        <Animated.View style={collapseStyle} />
        <Animated.View entering={stripSlide}>
          <View
            style={[styles.slotCard, { backgroundColor: colorTokens.surface, borderColor: colorTokens.borderSubtle }]}
          >
            <Text style={[styles.receiptLine, { color: colorTokens.scanCyan }]} numberOfLines={1}>
              {receiptText(folds) || "…"}
            </Text>
            <Pressable onPress={undo} accessibilityRole="button" accessibilityLabel="Undo" pressScale={motionTokens.pressedScaleLink} style={styles.undoButton}>
              <Text style={[styles.undoLabel, { color: colorTokens.scanCyan }]}>undo</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    );
  }

  return (
    <ReactionContext.Provider value={{ react }}>
      <View>
        <Animated.View style={collapseStyle}>
          <Animated.View
            style={cardStyle}
            onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
          >
            {children}
          </Animated.View>
          {gemBursts > 0 ? <GemParticle key={gemBursts} reduced={reduced} /> : null}
        </Animated.View>
      </View>
    </ReactionContext.Provider>
  );
}

/** Receipt text = the server's labels verbatim. The fatigue rule: up to two
 * folds narrate, longer responses compress to a count. */
function receiptText(folds: { label: string }[]): string {
  if (folds.length === 0) return "";
  if (folds.length <= 2) return folds.map((f) => f.label).join(" · ");
  return `hoardr learned ${folds.length} things`;
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: rhythmTokens.rowGap,
    marginTop: 2
  },
  barGroup: { flexDirection: "row", gap: rhythmTokens.cardGap },
  reactButton: { minWidth: 34, minHeight: 34, alignItems: "center", justifyContent: "center" },
  reactEmoji: { fontSize: 20 /* tokens:allow — emoji glyph sizing, not type-scale text */ },
  gemParticle: { position: "absolute", top: 8, alignSelf: "center", zIndex: 10 },
  gemEmoji: { fontSize: 26 /* tokens:allow — emoji glyph sizing, not type-scale text */ },
  slotCard: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: rhythmTokens.markerGap,
    borderRadius: radiusTokens.control,
    borderWidth: 1,
    paddingHorizontal: rhythmTokens.cardGap,
    minHeight: 46
  },
  stripPassed: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size
  },
  stripChip: {
    borderRadius: radiusTokens.chip,
    borderWidth: 1,
    paddingHorizontal: rhythmTokens.rowGap,
    minHeight: 32,
    justifyContent: "center"
  },
  stripChipLabel: {
    fontFamily: fontFamilyTokens.brandSans,
    fontSize: typeScaleTokens.caption.size
  },
  undoButton: { marginLeft: "auto", minHeight: 34, justifyContent: "center", paddingHorizontal: rhythmTokens.markerGap },
  undoLabel: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    fontWeight: "700"
  },
  receiptLine: {
    fontFamily: fontFamilyTokens.functionalMono,
    fontSize: typeScaleTokens.caption.size,
    flex: 1
  }
});
