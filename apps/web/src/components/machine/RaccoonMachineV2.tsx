"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./machine-v2.css";

/* ========================================================================
   RaccoonMachine v2 — unified collage sorting floor

   Improvements over v1:
   - Gantry track anchors cleanly at the stage seam (zero wire across hero)
   - Raccoon sits in 2.5D behind the top belt deck with die-cut sticker outline
   - Warm newsprint / polaroid collage cards replace muddy brown boxes
   - Smooth carry phase eliminates sideways gem teleport on release
   - Phone renders an authentic Hoardr Keeper Card with zero duplicate rows
   - Reduced-motion static poster scales properly via ResizeObserver
   ======================================================================== */

const W = 1200;
const H = 540;
const CARD_W = 132;
const CARD_H = 94;
const RACCOON_W = 140;
const RACCOON_SCALE = 1.6;
const RACCOON_IMG_RATIO = 888 / 520;
const RACCOON_RENDER_W = RACCOON_W * RACCOON_SCALE;
/* horizontal/vertical attach point: fraction of sprite width/height where the
   crane wire meets the crown of the head between the ears, so the raccoon
   reads as harnessed on the wire rather than floating next to it */
const RACCOON_GRIP_X = 0.5;
const RACCOON_GRIP_Y = 0.06;
/* vertical anchor: how far above the wire end the grip hangs, in machine
   units — constant across sprite sizes, so scaling the raccoon up extends
   him downward without moving his head */
const RACCOON_HANG = 80;
const RACCOON_LIFT = RACCOON_RENDER_W * RACCOON_IMG_RATIO * RACCOON_GRIP_Y + RACCOON_HANG;
/* how deep the crane wire dives into the sprite, as a fraction of its rendered
   height — deep enough that the tip stays buried behind the head and torso,
   so the wire reads as harnessed to his back even mid-sway */
const RACCOON_WIRE_BURIAL = 0.3;

const TOP_BELT_Y = 148;
const TOP_SPEED = 128;
const TOP_SCALE = 0.64;
const BOT_BELT_Y = 486;
const BOT_SPEED = 26;
const BOT_SCALE = 2.0;

const HOVER_LEN = 12;
const GRAB_LEN = 28;
const GRAVITY = 1550;

const BOOT_MS = 800;
const BOOT_LIFT = -860;
const SCROLL_RANGE_PX = 1100;
const SCROLL_LIFT = -520;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/* cubic-bezier solver matching the CSS timing-function math exactly. The
   poster animates its entrances in pure CSS and the live machine drives the
   same motion through --m2-machine-power in JS — the two curves must be
   identical or the hydration handoff ghosts. */
const cubicBezier = (x1: number, y1: number, x2: number, y2: number) => {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDerivX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const d = sampleDerivX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (hi - lo > 1e-6) {
      if (sampleX(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
};

/* CSS ease-in-out = cubic-bezier(0.42, 0, 0.58, 1): the machine assembly
   eases in and settles softly instead of slamming into place linearly.
   BOOT_SPLIT must match the hold percentage in the poster keyframes. */
const easeInOutCSS = cubicBezier(0.42, 0, 0.58, 1);
const BOOT_SPLIT = 0.45;
const bootMachinePower = (introT: number) =>
  easeInOutCSS(clamp01((introT - BOOT_SPLIT) / (1 - BOOT_SPLIT)));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

interface Spec {
  id: number;
  title: string;
  shortLabel: string;
  img: string;
  verdict: string;
  score: number;
  distance: string;
  estValue: string;
  gem: boolean;
  forYou?: string;
}

let specId = 0;
function spec(
  title: string,
  shortLabel: string,
  img: string,
  verdict: string,
  score: number,
  gem: boolean,
  distance = "1.2 mi",
  estValue = "$0",
  forYou = ""
): Spec {
  return { id: specId++, title, shortLabel, img, verdict, score, distance, estValue, gem, forYou };
}

const JUNK: Spec[] = [
  spec("natural garden compost, bagged", "COMPOST", "/listings/belt/85wTRgwUuThjanRTqZoko8.jpg", "it is, in fact, dirt. bagged dirt.", 4, false),
  spec("rain-x bug remover, 1 gal", "WASHER FLUID", "/listings/belt/niXGNQFdqVPND6SZJARz3r.jpg", "open. also: washer fluid.", 9, false),
  spec("asphalt-saturated glass fabric 4\u201d x 150\u2019", "ASPHALT FABRIC", "/listings/belt/mJPjvyoH3MMovPa6ByjMJn.jpg", "150 feet of a problem you don\u2019t have", 3, false),
  spec("business return window envelopes, #9", "ENVELOPES", "/listings/belt/6UkfXGcMJCMASW34nashfi.jpg", "the post office will not deliver mail without postage", 11, false),
  spec("hanging file folders and binders", "FILE FOLDERS", "/listings/belt/3qeQJosGyuVKmET2mgBhBC.jpg", "office debris, pre-organized", 13, false),
  spec("expired tea & dried flowers", "EXPIRED TEA", "/listings/belt/gLEbBJU3ks8Qn1nAx58P7z.jpg", "\u2018expired\u2019 doing heavy lifting", 6, false),
  spec("blue coolant, partial jug", "BLUE COOLANT", "/listings/belt/d62Petif3sNGWyu7iMdom7.jpg", "half a jug of blue. which blue? blue.", 5, false),
  spec("halogen h5001 for an old car", "HALOGEN", "/listings/belt/sR5KUpgo1rPve3hnaNGraG.jpg", "fits a car you don\u2019t own", 8, false),
  spec("plastic serving utensils for event", "UTENSILS", "/listings/belt/xmvssbJ5QqKNrrEwBb9CtJ.jpg", "single-use, multi-owner", 10, false),
  spec("plastic food storage, potluck grade", "FOOD STORAGE", "/listings/belt/53SZcH1NUBdTH47jCDrqNi.jpg", "stained in ways that predate you", 12, false),
  spec("32 inch samsung flat tv", "32\u201d TV", "/listings/belt/3f41e8MYSmjTXa9rHQu4M4.jpg", "the photo is a map. the tv is a leap of faith.", 14, false),
  spec("stair tread mats, never used", "STAIR MATS", "/listings/belt/4R2dPgW15hArX1GP4ghpaR.jpg", "new, never used, never wanted", 15, false),
  spec("100 pins", "100 PINS", "/listings/belt/hk3duMUuaBY3kDEHV7oASV.jpg", "100 pins. count them. someone did.", 7, false),
  spec("king size mattress, clean", "KING MATT", "/listings/belt/wHMdUx7FWunEj2U5VsGJi9.jpg", "every free mattress is a time machine you don't want", 3, false),
  spec("wood for fire wood", "FIRE WOOD", "/listings/belt/b2vHnWthhdbsPAzAXmLRv9.jpg", "it is wood. for fire. the listing said so itself.", 9, false),
  spec("wicker patio set, as is", "WICKER", "/listings/belt/rBBKQmKW49KBHikfdqSe26.jpg", "'as is' is doing a lot of legal work here", 7, false),
  spec("cedar siding, recycled", "SIDING", "/listings/belt/dXdVMvKq2hByCJi7uH1dq1.jpg", "someone else's house, in pieces", 4, false),
  spec("van bucket seats, pair", "VAN SEATS", "/listings/belt/rcNLLysh9DEEcZjC3gGTRJ.jpg", "the van is gone. the seats remain. they always remain.", 5, false),
  spec("office chair, originally $300", "OFFICE CHAIR", "/listings/belt/3EWqx4DCrjgHCJkXbBHNzW.jpg", "'originally $300' — the free-listing national anthem", 21, false),
  spec("3m hard hat, white", "HARD HAT", "/listings/belt/uKbgM11RzXM8dPwKEhDLsS.jpg", "safety equipment with a history is just a hat", 8, false),
  spec("huge foam bean bags", "BEAN BAGS", "/listings/belt/t6oi25j7Mrfz4eKwXyG6MP.jpg", "the foam expands. the regret is pre-expanded", 6, false),
  spec("rolling carry-on suitcase", "SUITCASE", "/listings/belt/o8xpwX99w1U2Dn5JWJb1X6.jpg", "it has been somewhere. you don't know where. that's the point.", 24, false),
  spec("garage sports organizer", "ORGANIZER", "/listings/belt/jWxDHpQQ1kJDspS7rtsP3h.jpg", "organizes the garage of someone more organized than you", 11, false),
  spec("kids play kitchen set", "PLAY KITCHEN", "/listings/belt/dnxXjkWFZFqCcXVjJk82Rh.jpg", "seven hundred small pieces, says the listing, quietly", 26, false),
  spec("gray swivel arm chair", "SWIVEL", "/listings/belt/f8GN97oGEK1x9WWgqFgvV9.jpg", "swivels. the bar for chairs is on the floor.", 12, false),
  spec("microwave, seeking owner", "MICROWAVE", "/listings/belt/fdC7JhT5K5YKqk8KpwmiEH.jpg", "'looking for a new owner' — it's a microwave, not a dog", 16, false),
  spec("youth gaming chair", "GAMING CHAIR", "/listings/belt/pyaVqnoT1SANwsSRgWkZBR.jpg", "for the youth. specifically the youth of 2016.", 10, false),
  spec("frigidaire dishwasher, curb", "DISHWASHER", "/listings/belt/2uR9tcLcwP4z34b536xhLo.jpg", "curb alert means the appliances can see the street now", 5, false),
  spec("tool pegboard + hangers", "PEGBOARD", "/listings/belt/4mASwABTJHEyVA1u4oTLEz.jpg", "tools not included. the dream of tools included.", 14, false),
  spec("executive chairs, burgundy, 2", "EXEC CHAIRS", "/listings/belt/1L9EeenHU22tV55v1tAzAe.jpg", "executive. burgundy. two. each word worse than the last.", 7, false),
  spec("folding tables", "TABLES", "/listings/belt/xhjyXqWfSSfnR6YKes9xCj.jpg", "they fold. that's the whole personality.", 18, false),
  spec("couch / folding bed", "FOLDING BED", "/listings/belt/gJsnobcAdkAjaBfJyny4AL.jpg", "the slash is doing structural work", 6, false),
  spec("ikea nyhamn sleeper sofa", "NYHAMN", "/listings/belt/1pxsJEN7peBb4faUYEc7SE.jpg", "slept on, sat on, disassembled once. the ikea trinity.", 22, false),
  spec("tee ball bat, single", "TEE BAT", "/listings/belt/ekSw5pxLUZwx7u8sGjpzkQ.jpg", "one bat. the season is either over or never started.", 8, false),
];

const GEMS: Spec[] = [
  spec("mid-century tufted sofa, charcoal tweed", "MCM SOFA", "/listings/belt/hUjxbxvW9gbSRPbLAMSz6S.jpg", "clean lines, no stains, real tweed. the listing lasted 40 minutes.", 95, true, "0.8 mi", "$650", "whoever\u2019s been sitting on the floor since the move. this is the whole living room in one pickup."),
  spec("large gray couch, you haul", "GRAY COUCH", "/listings/belt/owRujQS18WG2pUmQPmREiz.jpg", "no pet smell claimed, cushions intact. rare honest couch.", 88, true, "1.1 mi", "$300", "the group house that needs a second couch before sunday."),
  spec("permasteel 4-burner grill, works", "BBQ GRILL", "/listings/belt/t6DMuHWHwG2KaNQKm6GNaR.jpg", "\u2018it works\u2019 and the burners look it. propane not included, dignity is.", 87, true, "2.3 mi", "$180", "whoever grills this weekend. free grilled everything all summer."),
  spec("kids bike + razor scooters", "KIDS BIKE", "/listings/belt/6syfwH6q9AFs3Grrh7uSUy.jpg", "outgrown, not worn out. training wheels included in the deal.", 90, true, "1.7 mi", "$120", "the kid who is this close to pedaling. one year of use, one lifetime of triumphant wobbling."),
  spec("sturdy bookshelf, birch", "BOOKSHELF", "/listings/belt/pRcB3bz1WhWz1BPMaaK564.jpg", "straight shelves, no sag. holds books, plants, or degenerate tchotchke habit.", 85, true, "0.9 mi", "$90", "anyone with a floor pile that thinks it\u2019s a shelf."),
  spec("high-end swivel arm chair", "ARM CHAIR", "/listings/belt/rSSpRJEzJqXxjDG954gs5L.jpg", "listing says \u2018with damage\u2019. the damage is small, the chair is enormous value.", 84, true, "1.4 mi", "$220", "the reading corner that currently has a folding chair in it."),
  spec("writing desk 24\u201d x 16\u201d", "WRITING DESK", "/listings/belt/v6cYcAveLPy7amkoNDzTYJ.jpg", "compact, solid, zero wobble reported. fits the awkward nook.", 86, true, "2.1 mi", "$80", "the wfh setup that is currently a kitchen table and a prayer."),
];

/* ---------- visual quality meter ---------- */

function qualityTier(score: number): { label: string; level: number } {
  if (score >= 90) return { label: "shiny", level: 2 };
  return { label: "hoardr it", level: 1 };
}

function qualityGauge(score: number): { offset: number; x: number; y: number } {
  const bounded = Math.max(0, Math.min(100, score));
  const angle = Math.PI - (bounded / 100) * Math.PI;
  return {
    offset: 100 - bounded,
    x: 12 + 6.5 * Math.cos(angle),
    y: 12 - 6.5 * Math.sin(angle),
  };
}

function qualityGaugeHTML(score: number): string {
  const gauge = qualityGauge(score);
  return `<svg class="m2-kc-quality-gauge" viewBox="0 0 24 14" aria-hidden="true"><path class="m2-kc-quality-track" d="M4 12 A8 8 0 0 1 20 12"/><path class="m2-kc-quality-fill" d="M4 12 A8 8 0 0 1 20 12" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${gauge.offset}"/><line class="m2-kc-quality-needle" x1="12" y1="12" x2="${gauge.x.toFixed(2)}" y2="${gauge.y.toFixed(2)}"/><circle class="m2-kc-quality-hub" cx="12" cy="12" r="1.5"/></svg>`;
}

function qualityMeterHTML(score: number): string {
  const quality = qualityTier(score);
  return `<span class="m2-kc-quality" data-level="${quality.level}" aria-label="${quality.label} quality, score ${score} out of 100">${qualityGaugeHTML(score)}</span>`;
}

function QualityMeter({ score }: { score: number }) {
  const quality = qualityTier(score);
  const gauge = qualityGauge(score);
  return (
    <span className="m2-kc-quality" data-level={quality.level} aria-label={`${quality.label} quality, score ${score} out of 100`}>
      <svg className="m2-kc-quality-gauge" viewBox="0 0 24 14" aria-hidden="true">
        <path className="m2-kc-quality-track" d="M4 12 A8 8 0 0 1 20 12" />
        <path
          className="m2-kc-quality-fill"
          d="M4 12 A8 8 0 0 1 20 12"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={gauge.offset}
        />
        <line className="m2-kc-quality-needle" x1="12" y1="12" x2={gauge.x} y2={gauge.y} />
        <circle className="m2-kc-quality-hub" cx="12" cy="12" r="1.5" />
      </svg>
    </span>
  );
}

/* ---------- real-listing photo card content ---------- */

function cardInnerHTML(s: Spec, judgedGem: boolean): string {
  const badge = judgedGem
    ? `<span class="m2-card-score">${s.score}</span>`
    : `<span class="m2-card-tag">CL·FREE</span>`;
  const footer = judgedGem
    ? `<span class="m2-card-label m2-card-label-gem"><b>${s.shortLabel}</b><i>${s.estValue}</i></span>`
    : `<span class="m2-card-label"><b>${s.shortLabel}</b></span>`;
  /* eager by design: boot-choreography cards enter within the first second,
     so lazy loading would defer the fetch until they slide in — photos would
     pop into blank frames mid-sequence. these are tiny above-fold assets. */
  return `<img class="m2-card-img" src="${s.img}" alt="" draggable="false" fetchpriority="high"/>
    <span class="m2-card-free">FREE</span>
    ${badge}
    ${footer}`;
}

function setCardContent(el: HTMLElement, s: Spec, judgedGem: boolean): void {
  el.innerHTML = cardInnerHTML(s, judgedGem);
}

/* ---------- runtime entities ---------- */

interface Item {
  el: HTMLDivElement;
  spec: Spec;
  x: number;
  grabbed: boolean;
  dir?: number;
  landedAt?: number;
  w?: number; // top-stream cards vary in shape — messy collage river
  h?: number;
  rot?: number;
  sink?: number; // vertical jitter: some cards sink slightly into the belt
  sc?: number; // per-card scale jitter — varied sizes break legibility
}

interface Falling {
  el: HTMLDivElement;
  spec: Spec;
  x: number;
  y: number;
  y0: number;
  vy: number;
  rot: number;
}

interface Particle {
  el: HTMLDivElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  s0: number;
  s1: number;
  t: number;
}

interface Absorbing {
  el: HTMLDivElement;
  spec: Spec;
  x: number;
  t: number;
  dir: number;
}

type Phase =
  | { name: "patrol"; until: number }
  | { name: "track"; item: Item }
  | { name: "dive"; item: Item }
  | { name: "hoist"; item: Item; until: number }
  | { name: "inspect"; item: Item; until: number }
  | { name: "carry"; targetX: number; until: number }
  | { name: "fling" }
  | { name: "release"; until: number }
  | { name: "frenzy"; until: number; nextFling: number }
  | { name: "retract"; until: number };

export default function RaccoonMachineV2() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLDivElement>(null);
  const machineRef = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = window.matchMedia("(max-width: 760px)");
    const sync = () => setReduced(mq.matches || narrow.matches);
    sync();
    mq.addEventListener("change", sync);
    narrow.addEventListener("change", sync);
    return () => {
      mq.removeEventListener("change", sync);
      narrow.removeEventListener("change", sync);
    };
  }, []);

  /* The server-rendered poster is the zero-latency first frame; keep it scaled
     even after the live machine takes over so the handoff never exposes an
     empty or wrongly-sized scene. */
  useEffect(() => {
    const wrap = wrapRef.current;
    const poster = posterRef.current;
    if (!wrap || !poster) return;
    const resize = () => {
      poster.style.transform = `scale(${wrap.clientWidth / W})`;
      const rect = poster.getBoundingClientRect();
      const scale = rect.width / W;
      if (!document.documentElement.classList.contains("m2-crane-live")) {
        const rootStyle = document.documentElement.style;
        rootStyle.setProperty("--crane-x", `${rect.left + window.scrollX + 560 * scale}px`);
        rootStyle.setProperty("--crane-wire-h", `${Math.max(0, rect.top + window.scrollY - 6)}px`);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty("--crane-x", "-100px");
    };
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    const machine = machineRef.current;
    if (!wrap || !machine || reduced) return;

    machine.innerHTML = "";
    machine.style.pointerEvents = "auto";
    machine.classList.remove("m2-live-ready");
    document.documentElement.classList.add("m2-crane-live");
    const poster = posterRef.current;
    poster?.classList.remove("m2-poster-ceded");

    let scrollYNow = window.scrollY;
    const onScroll = () => {
      scrollYNow = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    /* noir wave structure: the overlay grayscale is a saturation blend layer —
       backdrop-filter cannot be clipped in WebKit, so the widening circle only
       works cross-browser as a blend. blending is confined by any ancestor
       stacking context, so the wrapper carries no z-index/clip/transform; the
       overlay and vignette wear their own z-indexes and share one per-frame
       evenodd clip path (circle + intersected card hole) computed in the tick. */
    const noirClip = document.createElement("div");
    noirClip.className = "m2-noir-clip";
    const noirOverlay = document.createElement("div");
    noirOverlay.className = "m2-noir-overlay";
    const noirVignette = document.createElement("div");
    noirVignette.className = "m2-noir-vignette";
    noirClip.appendChild(noirOverlay);
    noirClip.appendChild(noirVignette);
    document.body.appendChild(noirClip);

    /* Machine document geometry is scroll-invariant: scrolling changes the
       viewport rect but `rect.top + scrollY` stays constant. Cache it instead
       of forcing layout inside every animation frame. */
    let machineScale = 1;
    let machineDocLeft = 0;
    let machineDocTop = 0;
    const measure = () => {
      machineScale = wrap.clientWidth / W;
      machine.style.transform = `scale(${machineScale})`;
      const rect = machine.getBoundingClientRect();
      machineDocLeft = rect.left + window.scrollX;
      machineDocTop = rect.top + window.scrollY;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    document.fonts?.ready.then(measure).catch(() => undefined);

    /* Boot and scroll are two ends of the same crane/power system:
       power up when the live machine first appears, power down as the
       visitor scrolls away. These are render offsets/multipliers only — the
       raccoon's behavioral `len` remains owned by the state machine. */
    const playBoot = scrollYNow < 24;
    const posterBootAnimation = poster?.querySelector<HTMLElement>(".m2-pendulum")?.getAnimations()[0];
    const bootStart = typeof posterBootAnimation?.startTime === "number" ? posterBootAnimation.startTime : 0;
    const initialIntroT = playBoot ? clamp01((performance.now() - bootStart) / BOOT_MS) : 1;
    const initialIntroPower = easeOutCubic(initialIntroT);
    machine.style.setProperty("--m2-machine-power", bootMachinePower(initialIntroT).toFixed(3));
    let craneLift = (1 - initialIntroPower) * BOOT_LIFT;
    let beltTimeTop = 0;
    let beltTimeBottom = 0;

    /* ----- architectural floor guides ----- */
    const floor = document.createElement("div");
    floor.className = "m2-floor";
    floor.innerHTML = `
      <div class="m2-chute m2-chute-l"><div class="m2-chute-label">↓ keepers</div></div>
      <div class="m2-chute m2-chute-r"><div class="m2-chute-label">↓ keepers</div></div>
      <div class="m2-rail-marks">
        <span>01 // watch</span>
        <span>02 // judge</span>
        <span>03 // alert</span>
      </div>`;
    machine.appendChild(floor);

    /* ----- belts ----- */
    const rollers: { el: HTMLDivElement; r: number; speed: number; channel: "top" | "bottom" }[] = [];
    const beltConfs = [
      { cls: "m2-bt", h: 16, speed: TOP_SPEED, ends: [] as number[], channel: "top" as const },
      { cls: "m2-bb1", h: 18, speed: BOT_SPEED, ends: [1] as number[], channel: "bottom" as const },
      { cls: "m2-bb2", h: 18, speed: -BOT_SPEED, ends: [0, 1] as number[], channel: "bottom" as const },
    ];
    for (const conf of beltConfs) {
      const zone = document.createElement("div");
      zone.className = `m2-belt ${conf.cls}`;
      const tread = document.createElement("div");
      tread.className = "m2-belt-tread";
      zone.appendChild(tread);
      machine.appendChild(zone);
      for (const side of conf.ends) {
        const d = conf.h - 4;
        const roll = document.createElement("div");
        roll.className = "m2-roller";
        roll.style.width = `${d}px`;
        roll.style.height = `${d}px`;
        roll.style.left = side === 0 ? "3px" : "";
        roll.style.right = side === 1 ? "3px" : "";
        roll.style.marginTop = `${-d / 2}px`;
        zone.appendChild(roll);
        rollers.push({ el: roll, r: d / 2, speed: conf.speed, channel: conf.channel });
      }
    }
    const treadTop = machine.querySelector<HTMLDivElement>(".m2-bt .m2-belt-tread")!;
    const treadBotL = machine.querySelector<HTMLDivElement>(".m2-bb1 .m2-belt-tread")!;
    const treadBotR = machine.querySelector<HTMLDivElement>(".m2-bb2 .m2-belt-tread")!;

    /* ----- raccoon rig clipped cleanly behind top belt deck ----- */
    const rigClip = document.createElement("div");
    rigClip.className = "m2-rig-clip";
    const rig = document.createElement("div");
    rig.className = "m2-rig";
    const pendulum = document.createElement("div");
    pendulum.className = "m2-pendulum";
    const wire = document.createElement("div");
    wire.className = "m2-wire";
    const rac = document.createElement("div");
    rac.className = "m2-raccoon";
    rac.style.width = `${RACCOON_RENDER_W}px`;
    rac.innerHTML = `<img src="/mascot/raccoon-pawsup-520.webp" alt="Raccoon reaching up with both paws to inspect free listings" draggable="false" />`;
    pendulum.appendChild(wire);
    pendulum.appendChild(rac);
    rig.appendChild(pendulum);
    rigClip.appendChild(rig);
    machine.appendChild(rigClip);

    /* ----- overhead counter ----- */
    const counter = document.createElement("div");
    counter.className = "m2-counter";
    counter.innerHTML = `
      <div class="m2-counter-live"><span class="m2-live-dot"></span><span>live</span></div>
      <div class="m2-counter-group">
        <span class="m2-counter-label">scanned</span>
        <span class="m2-counter-val m2-scan">094</span>
      </div>
      <div class="m2-counter-group">
        <span class="m2-counter-label">worth your time</span>
        <span class="m2-counter-val m2-gems">03</span>
      </div>`;
    // machine.appendChild(counter); // hidden: redundant with the phone UI — kept for possible return
    const scanEl = counter.querySelector<HTMLSpanElement>(".m2-scan")!;
    const gemEl = counter.querySelector<HTMLSpanElement>(".m2-gems")!;

    /* ----- central phone (authentic Hoardr keeper card) ----- */
    const phone = document.createElement("div");
    phone.className = "m2-phone m2-phone-empty";
    phone.innerHTML = `
      <div class="m2-phone-screen">
        <div class="m2-phone-island"></div>
        <div class="m2-phone-idle"><i></i><span>scanning the stream…</span></div>
        <div class="m2-phone-header">
          <span class="m2-phone-ratio"><span class="m2-pr-text">94 scanned · 3 worth it</span><i></i></span>
        </div>
        <div class="m2-keeper-card" role="button" tabindex="0" aria-label="Inspect keeper in bullet time">
          <div class="m2-kc-thumb">
            ${qualityMeterHTML(GEMS[1].score)}
          </div>
          <div class="m2-kc-body">
            <div class="m2-kc-heading">
              <div class="m2-kc-title"></div>
              <span class="m2-kc-value">FREE</span>
            </div>
            <div class="m2-kc-meta"><i></i><span class="m2-kc-meta-text"></span></div>
            <div class="m2-kc-receipt">
              <span class="m2-kc-receipt-label">worth it because</span>
              <div class="m2-kc-verdict"></div>
            </div>
          </div>
          <div class="m2-kc-actions">
            <span class="m2-kc-btn m2-kc-btn-claim">Claim it</span>
          </div>
        </div>
      </div>`;
    machine.appendChild(phone);

    const prText = phone.querySelector<HTMLSpanElement>(".m2-pr-text")!;
    const keeperCardEl = phone.querySelector<HTMLDivElement>(".m2-keeper-card")!;
    const kcActions = phone.querySelector<HTMLDivElement>(".m2-kc-actions")!;
    const kcThumb = phone.querySelector<HTMLDivElement>(".m2-kc-thumb")!;
    const kcQuality = phone.querySelector<HTMLSpanElement>(".m2-kc-quality")!;
    const kcQualityFill = phone.querySelector<SVGPathElement>(".m2-kc-quality-fill")!;
    const kcQualityNeedle = phone.querySelector<SVGLineElement>(".m2-kc-quality-needle")!;
    const kcTitle = phone.querySelector<HTMLDivElement>(".m2-kc-title")!;
    const kcMeta = phone.querySelector<HTMLSpanElement>(".m2-kc-meta-text")!;
    const kcVerdict = phone.querySelector<HTMLDivElement>(".m2-kc-verdict")!;

    /* ----- hover caption ----- */
    const caption = document.createElement("div");
    caption.className = "m2-caption";
    machine.appendChild(caption);
    let captionTimer = 0;
    const showCaption = (text: string) => {
      caption.textContent = text;
      caption.style.opacity = "1";
      window.clearTimeout(captionTimer);
      captionTimer = window.setTimeout(() => {
        caption.style.opacity = "0";
      }, 2400);
    };

    /* ----- non-repeating gem queue ----- */
    const recentGemIds: number[] = [GEMS[1].id, GEMS[0].id, GEMS[2].id];
    const drawNextGem = (): Spec => {
      const pool = GEMS.filter((g) => !recentGemIds.slice(-3).includes(g.id));
      const chosen = pool[Math.floor(Math.random() * pool.length)] ?? GEMS[0];
      recentGemIds.push(chosen.id);
      if (recentGemIds.length > 5) recentGemIds.shift();
      return chosen;
    };
    /* no-repeat window: the strip reads as distinct listings, not a photocopier */
    const recentDraws: number[] = [];
    const drawSpec = (): Spec => {
      if (Math.random() < 0.1) return drawNextGem();
      const windowLen = Math.min(12, JUNK.length - 4);
      for (let tries = 0; tries < 8; tries++) {
        const cand = JUNK[Math.floor(Math.random() * JUNK.length)];
        if (!recentDraws.includes(cand.id)) {
          recentDraws.push(cand.id);
          if (recentDraws.length > windowLen) recentDraws.shift();
          return cand;
        }
      }
      return JUNK[Math.floor(Math.random() * JUNK.length)];
    };

    /* ----- state ----- */
    let spawnCount = 0;
    const itemsTop: Item[] = [];
    const itemsBot: Item[] = [];
    const falling: Falling[] = [];
    const particles: Particle[] = [];
    const absorbing: Absorbing[] = [];
    let scanned = 0;
    let gems = 0;
    let inspectOpen = false;

    let activeSpec: Spec = GEMS[1];

    const scanSummary = () => `${scanned} scanned · ${gems} worth it`;

    const renderPhone = (justVerified: boolean) => {
      prText.textContent = scanSummary();
      kcThumb.style.backgroundImage = `url("${activeSpec.img}")`;
      const quality = qualityTier(activeSpec.score);
      kcQuality.setAttribute("aria-label", `${quality.label} quality, score ${activeSpec.score} out of 100`);
      kcQuality.dataset.level = String(quality.level);
      const gauge = qualityGauge(activeSpec.score);
      kcQualityFill.style.strokeDashoffset = String(gauge.offset);
      kcQualityNeedle.setAttribute("x2", gauge.x.toFixed(2));
      kcQualityNeedle.setAttribute("y2", gauge.y.toFixed(2));
      kcTitle.textContent = activeSpec.title;
      kcMeta.textContent = `${activeSpec.distance} · ${justVerified ? "verified just now" : "verified 40s ago"}`;
      kcVerdict.textContent = activeSpec.verdict;
    };

    const syncCounters = () => {
      scanEl.textContent = String(scanned).padStart(3, "0");
      gemEl.textContent = String(gems).padStart(2, "0");
      prText.textContent = scanSummary();
    };

    syncCounters();
    renderPhone(false);

    /* ----- bullet-time inspection mode ----- */
    let colorHoleSource: HTMLElement | null = null;

    const NOIR_REST_CLIP = "circle(0px at 50% 50%)";

    const removeColorHole = () => {
      colorHoleSource = null;
      /* rest state must be a fully closed clip, never "" — an unclipped
         overlay would gray the whole page */
      noirOverlay.style.clipPath = NOIR_REST_CLIP;
      noirVignette.style.clipPath = NOIR_REST_CLIP;
    };

    /* noir wave animation state: progress is unitless (radius derives from the
       live max radius each frame), so resize/scroll never breaks the wave.
       the easing matches the original CSS transition curve. */
    const NOIR_MS = 520;
    const noirEase = cubicBezier(0.22, 0.9, 0.26, 1);
    let noirProgress = 0;
    let noirAnim: { from: number; dir: 1 | -1; start: number } | null = null;

    const syncColorHole = () => {
      if (noirAnim) {
        const t = noirEase(clamp01((performance.now() - noirAnim.start) / NOIR_MS));
        noirProgress =
          noirAnim.dir === 1 ? noirAnim.from + (1 - noirAnim.from) * t : noirAnim.from * (1 - t);
        if (t >= 1) {
          const closing = noirAnim.dir === -1;
          noirAnim = null;
          if (closing) {
            removeColorHole();
            return;
          }
        }
      }
      if (!colorHoleSource) return;
      if (!colorHoleSource.isConnected) {
        removeColorHole();
        return;
      }

      /* the keeper card is axis-aligned — measure its viewport rect directly.
         (the probe-matrix approach anchored to the wrong origin because the
         card isn't a positioned element) */
      const r = colorHoleSource.getBoundingClientRect();
      /* the card deliberately bleeds below its interactive content; the color
         hole must not inherit that dead tail, or bullet time punches a colored
         rectangle into the paper section below the phone */
      const holeBottom = Math.min(r.bottom, kcActions.getBoundingClientRect().bottom);

      const cx = r.left + r.width / 2;
      const cy = r.top + (holeBottom - r.top) / 2;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxR =
        Math.ceil(
          Math.max(Math.hypot(cx, cy), Math.hypot(vw - cx, cy), Math.hypot(cx, vh - cy), Math.hypot(vw - cx, vh - cy))
        ) + 2;
      const rad = noirProgress * maxR;
      const f = (n: number) => n.toFixed(2);

      /* circle as two arcs + the card hole as a rect, in one evenodd path.
         the hole is intersected with the circle's inscribed square, so it can
         never extend beyond the circle — the boolean circle-minus-rect stays
         exact at every radius and the wave's colored center grows out of the
         card rather than the card ever being caught in the noir. */
      let d = `M ${f(cx - rad)} ${f(cy)} A ${f(rad)} ${f(rad)} 0 1 0 ${f(cx + rad)} ${f(cy)} A ${f(rad)} ${f(rad)} 0 1 0 ${f(cx - rad)} ${f(cy)} Z`;
      const half = rad / Math.SQRT2;
      const hx1 = Math.max(r.left, cx - half);
      const hx2 = Math.min(r.right, cx + half);
      const hy1 = Math.max(r.top, cy - half);
      const hy2 = Math.min(holeBottom, cy + half);
      if (hx2 > hx1 && hy2 > hy1) {
        d += ` M ${f(hx1)} ${f(hy1)} L ${f(hx2)} ${f(hy1)} L ${f(hx2)} ${f(hy2)} L ${f(hx1)} ${f(hy2)} Z`;
      }
      const clip = `path(evenodd, "${d}")`;
      noirOverlay.style.clipPath = clip;
      noirVignette.style.clipPath = clip;
    };

    const attachColorHole = (el: HTMLElement) => {
      removeColorHole();
      colorHoleSource = el;
      syncColorHole();
    };

    const dismissInspection = () => {
      machine.classList.remove("m2-bullet-time");
      inspectOpen = false;
      keeperCardEl.setAttribute("aria-pressed", "false");
      if (colorHoleSource) {
        /* shrink the wave back into the card; the color hole stays punched
           until the circle has fully closed, then releases (in the tick) */
        noirAnim = { from: noirProgress, dir: -1, start: performance.now() };
      }
    };

    const openInspection = () => {
      /* reopening mid-close interpolates from the current radius — the wave
         just re-expands from wherever it had shrunk to */
      inspectOpen = true;
      machine.classList.add("m2-bullet-time");
      keeperCardEl.setAttribute("aria-pressed", "true");
      attachColorHole(keeperCardEl);
      noirAnim = { from: noirProgress, dir: 1, start: performance.now() };
      showCaption("bullet time — click the phone again or press esc");
    };

    const toggleInspection = () => {
      if (inspectOpen) dismissInspection();
      else openInspection();
    };

    keeperCardEl.setAttribute("aria-pressed", "false");
    keeperCardEl.addEventListener("click", toggleInspection);
    keeperCardEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        toggleInspection();
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && inspectOpen) {
        dismissInspection();
        keeperCardEl.focus();
      }
    };
    window.addEventListener("keydown", onKey);

    /* ----- card factory ----- */
    /* top-stream shape variants: landscape / portrait / square, plus rotation.
       The river is meant to be beyond human-readable — a jumbled feed, not a shelf */
    const streamVariant = (): { w: number; h: number; rot: number; sink: number; sc: number } => {
      const kind = Math.random();
      let w: number, h: number;
      if (kind < 0.4) { w = CARD_W; h = CARD_H; }              // landscape
      else if (kind < 0.75) { w = 96; h = 128; }             // portrait — most real listing photos
      else { w = 106; h = 106; }                             // square
      const r = Math.random();
      let rot: number;
      if (r < 0.42) rot = Math.random() * 10 - 5;            // upright-ish, casual tilt
      else if (r < 0.66) rot = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 20); // tipped hard
      else if (r < 0.8) rot = (Math.random() < 0.5 ? -1 : 1) * (70 + Math.random() * 30); // sideways
      else rot = 168 + Math.random() * 24;                   // upside down — pure junk energy
      /* sink negative = riding on top of the pile, positive = pressed low —
         cards overlap in 2D, not just side by side */
      return { w, h, rot, sink: Math.random() * 14 - 4, sc: 0.52 + Math.random() * 0.24 };
    };
    const applyVariant = (el: HTMLDivElement, v: { w: number; h: number; rot: number }) => {
      el.style.width = `${v.w}px`;
      el.style.height = `${v.h}px`;
      /* upside-down cards must spin around their center — rotating 180° about
         the bottom edge would swing the whole card beneath the belt */
      el.style.transformOrigin = Math.abs(v.rot) > 40 ? "50% 50%" : "50% 100%";
    };

    const makeCard = (s: Spec, judgedGem: boolean, interactive: boolean): HTMLDivElement => {
      const el = document.createElement("div");
      el.className = judgedGem ? "m2-card m2-gem" : "m2-card";
      setCardContent(el, s, judgedGem);
      if (interactive) {
        el.style.pointerEvents = "auto";
        el.style.cursor = "default";
        el.tabIndex = judgedGem ? 0 : -1;
        if (judgedGem) {
          el.setAttribute("role", "button");
          el.setAttribute("aria-label", `keeper: ${s.title}, score ${s.score}`);
        }
        const cap = () =>
          showCaption(
            judgedGem
              ? `${s.title} (${s.estValue}) — ${s.verdict} · verified keeper`
              : `${s.title} — ${s.verdict}`
          );
        el.addEventListener("mouseenter", cap);
        el.addEventListener("focus", cap);
        /* judged gems are clickable: bullet time — the same inspection the
           phone's keeper card toggles. noise cards stay inert. */
        if (judgedGem) {
          el.style.cursor = "pointer";
          el.addEventListener("click", (ev) => {
            ev.stopPropagation();
            toggleInspection();
          });
          el.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              toggleInspection();
            }
          });
        }
      }
      return el;
    };

    /* ----- raccoon kinematics ----- */
    const raccoon = {
      x: 560,
      vx: 0,
      len: HOVER_LEN,
      sway: 0,
      swayV: 0,
      bodyRot: 0,
      recoil: 0,
    };
    const visualLen = () => raccoon.len + craneLift;

    /* Held card lives in unclipped foreground so it cleanly clears the top belt */
    const held = makeCard(GEMS[0], false, false);
    held.style.display = "none";
    held.style.zIndex = "26";
    const scanline = document.createElement("div");
    scanline.className = "m2-scanline";
    held.appendChild(scanline);
    machine.appendChild(held);

    let heldSpec: Spec | null = null;

    let phase: Phase = { name: "patrol", until: 0.8 };

    const publishCrane = () => {
      const docX = machineDocLeft + raccoon.x * machineScale;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty("--crane-x", `${docX}px`);
      const raccoonTop = machineDocTop + (visualLen() - RACCOON_LIFT) * machineScale;
      const burial = RACCOON_RENDER_W * RACCOON_IMG_RATIO * RACCOON_WIRE_BURIAL * machineScale;
      rootStyle.setProperty("--crane-wire-h", `${Math.max(0, raccoonTop - 8 + burial)}px`);
      rootStyle.setProperty("--crane-sway", `${raccoon.sway}deg`);
    };

    const setRigTransform = () => {
      publishCrane();
      rig.style.transform = `translate3d(${raccoon.x}px, 0px, 0)`;
      /* trolley pivot: the car hangs ~12px below the top rail in document
         space — express it in machine units above the machine's top edge */
      const pivotY = (12 - machineDocTop) / machineScale;
      pendulum.style.transformOrigin = `0px ${pivotY}px`;
      pendulum.style.transform = `rotate(${raccoon.sway}deg)`;
      wire.style.height = `${Math.max(0, visualLen() - RACCOON_LIFT + 4)}px`;
      rac.style.transform = `translate3d(${-RACCOON_RENDER_W * RACCOON_GRIP_X}px, ${visualLen() - RACCOON_LIFT}px, 0) rotate(${raccoon.bodyRot + raccoon.recoil}deg)`;
      if (heldSpec) {
        const holdY = visualLen() + 74;
        held.style.transform = `translate3d(${raccoon.x - CARD_W / 2}px, ${holdY}px, 0) rotate(${raccoon.sway * 1.4}deg) scale(0.76)`;
      }
    };

    const fling = (s: Spec, ox?: number, oy?: number, frenzy = false) => {
      const el = makeCard(s, false, false);
      const dir = Math.random() < 0.5 ? -1 : 1;
      const toward = Math.random() < 0.45;
      el.style.zIndex = toward ? "29" : "14";
      el.style.transformOrigin = "50% 50%";
      const x0 = ox ?? raccoon.x;
      const y0 = oy ?? visualLen() + 80;
      el.style.transform = `translate3d(${x0 - CARD_W / 2}px, ${y0}px, 0) scale(0.74)`;
      machine.appendChild(el);
      particles.push({
        el,
        x: x0,
        y: y0,
        vx: dir * ((frenzy ? 380 : 330) + Math.random() * (frenzy ? 420 : 300)),
        vy: -((frenzy ? 540 : 480) + Math.random() * (frenzy ? 380 : 260)),
        rot: 0,
        vr: dir * ((frenzy ? 760 : 640) + Math.random() * (frenzy ? 900 : 760)),
        s0: 0.74,
        s1: toward ? 1.45 : 0.3,
        t: 0,
      });
    };

    /* thrifting sweep: rather than random-access picks, he chooses a stretch of
       belt and works through the pile ONE CARD AT A TIME — small methodical
       hops downstream until the window runs out, then he turns and sweeps back
       upstream through the fresh inventory flowing toward him. gems are simply
       whatever the sweep reaches: a dozen rejections, then a keeper — the
       product's own math. occasionally a visible gem pulls him out of sequence
       (he spotted something shiny two cards ahead). */
    let sweepDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    let preferGemOnce = false;
    let lastFrenzy = -999;
    let tossStreak = 0;
    const pickCandidate = (): Item | null => {
      const window_ = itemsTop.filter((i) => !i.grabbed && i.x > 210 && i.x < 900);
      if (!window_.length) return null;

      /* rare out-of-sequence grab: a gem in the window catches his eye —
         guaranteed right after a frenzy (the dig unearths the keeper) */
      const gemsAvail = window_.filter((i) => i.spec.gem);
      if (gemsAvail.length && (preferGemOnce || Math.random() < 0.15)) {
        preferGemOnce = false;
        return gemsAvail[Math.floor(Math.random() * gemsAvail.length)];
      }
      preferGemOnce = false;

      /* nearest card in the sweep direction — cards are densely packed, so
         this is almost always a short hop to the adjacent listing */
      const nextInDir = () =>
        window_
          .filter((i) => (sweepDir > 0 ? i.x >= raccoon.x - 20 : i.x <= raccoon.x + 20))
          .sort((a, b) => (sweepDir > 0 ? a.x - b.x : b.x - a.x))[0];
      const inDir = nextInDir();
      if (inDir) return inDir;

      /* end of the stretch: turn around and sweep back through what flowed in */
      sweepDir = sweepDir === 1 ? -1 : 1;
      const inFlip = nextInDir();
      if (inFlip) return inFlip;

      /* nothing in the window at all — restart nearest, direction toward it */
      const nearest = [...window_].sort((a, b) => Math.abs(a.x - raccoon.x) - Math.abs(b.x - raccoon.x))[0] ?? null;
      if (nearest) sweepDir = nearest.x >= raccoon.x ? 1 : -1;
      return nearest;
    };

    /* stream clip: top-belt cards render inside a layer cut off mid-belt,
       so rotated corners slice into the belt instead of hanging below it */
    const streamClip = document.createElement("div");
    streamClip.style.position = "absolute";
    streamClip.style.left = "0";
    streamClip.style.top = "0";
    streamClip.style.width = "1200px";
    streamClip.style.height = `${TOP_BELT_Y + 9}px`;
    streamClip.style.overflow = "hidden";
    streamClip.style.pointerEvents = "none";
    streamClip.style.zIndex = "19";
    machine.appendChild(streamClip);

    /* ----- empty opening frame -----
       the machine powers on bare: no stream cards, no gems, nothing in the
       phone. the belts slide in empty and the natural spawner fills them from
       offstage left — the conveyor startup IS the entrance, and the first
       keeper reaching the phone is an earned moment instead of a given. this
       also makes the hydration handoff trivially clean: there is no card
       arrangement to replicate, so nothing can double-expose. */

    /* ----- main animation loop ----- */
    /* The machine sleeps when fully scrolled out of view: the rAF heartbeat
       continues (microseconds) but no physics, spawning, or style writes run
       for a machine nobody can see. Bullet time forces it awake since its
       overlay is fixed full-screen. */
    let machineOnScreen = true;
    const io = new IntersectionObserver((entries) => {
      machineOnScreen = entries[entries.length - 1].isIntersecting;
    });
    io.observe(machine);
    let last = performance.now();
    let time = 0;
    let timeScale = 1;
    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.05) dt = 0.05;
      if (!machineOnScreen && !inspectOpen) return;
      const targetTimeScale = inspectOpen ? 0.14 : 1;
      timeScale += (targetTimeScale - timeScale) * Math.min(1, dt * 7);
      dt *= timeScale;
      time += dt;

      /* The poster runs the same timed descent in CSS before hydration, so
         the live boot continues from that animation's document-timeline start
         rather than the moment React happened to finish hydrating. Slow
         hydration therefore skips the cinematic instead of restarting it with
         a visible jump. */
      const introT = playBoot ? clamp01((now - bootStart) / BOOT_MS) : 1;
      const introPower = easeOutCubic(introT);
      /* Scroll is direct manipulation: keep the crane/belt response linear so
         the machine never accelerates away from the visitor's gesture. */
      const scrollOut = clamp01(scrollYNow / SCROLL_RANGE_PX);
      const machinePower = playBoot ? bootMachinePower(introT) : 1;
      machine.style.setProperty("--m2-machine-power", machinePower.toFixed(3));
      const beltPower = introPower * (1 - scrollOut);
      const topBeltPower = beltPower;
      const bottomBeltPower = Math.sqrt(beltPower);
      craneLift = (1 - introPower) * BOOT_LIFT + scrollOut * SCROLL_LIFT;
      const topBeltDt = dt * topBeltPower;
      const bottomBeltDt = dt * bottomBeltPower;
      beltTimeTop += topBeltDt;
      beltTimeBottom += bottomBeltDt;

      /* Spawn continuous stream on top belt — each card exactly adjacent to the last */
      const newest = itemsTop.length
        ? itemsTop.reduce((a, b) => (a.x < b.x ? a : b))
        : null;
      const newestEdge = newest ? newest.x + ((newest.w ?? CARD_W) * TOP_SCALE) / 2 : 9999;
      /* boot theater: no cards materialize before the belts have slid in —
         the stream starts flowing in from offstage left only as the conveyor
         arrives, so the belt's entrance and the first listings chase each
         other onto the stage instead of fading in over empty machinery */
      if (newestEdge > 0 && machinePower > 0) {
        spawnCount += 1;
        const s = spawnCount === 3 ? drawNextGem() : drawSpec();
        const el = makeCard(s, false, true);
        const v = streamVariant();
        applyVariant(el, v);
        streamClip.appendChild(el);
        /* overlap: centers closer than either half-width — the pile stays jumbled */
        const gap = ((newest?.w ?? CARD_W) / 2 + v.w / 2) * TOP_SCALE * (0.3 + Math.random() * 0.18);
        itemsTop.push({
          el,
          spec: s,
          x: newest ? newest.x - gap : -v.w,
          grabbed: false,
          w: v.w,
          h: v.h,
          rot: v.rot,
          sink: v.sink,
          sc: v.sc,
        });
      }

      /* Move top belt items — during boot the cards physically ride the belt's
         slide-in offset (they sit ON the conveyor), which also keeps them
         pixel-aligned with the poster's slide-in entrance at handoff */
      const topEntryX = (1 - machinePower) * -1300;
      const botEntryL = (1 - machinePower) * -450;
      const botEntryR = (1 - machinePower) * 450;
      for (let i = itemsTop.length - 1; i >= 0; i--) {
        const it = itemsTop[i];
        if (it.grabbed) continue;
        it.x += TOP_SPEED * topBeltDt;
        const cw = it.w ?? CARD_W;
        const ch = it.h ?? CARD_H;
        const ty = TOP_BELT_Y - ch + (it.sink ?? 0);
        it.el.style.transform = `translate3d(${it.x - cw / 2 + topEntryX}px, ${ty}px, 0) rotate(${it.rot ?? 0}deg) scale(${it.sc ?? TOP_SCALE})`;
        if (it.x > W + CARD_W) {
          scanned++;
          syncCounters();
          it.el.remove();
          itemsTop.splice(i, 1);
        }
      }

      /* Move bottom belt gems toward phone */
      for (let i = itemsBot.length - 1; i >= 0; i--) {
        const it = itemsBot[i];
        const dir = it.dir ?? 1;
        it.x += BOT_SPEED * bottomBeltDt * dir;
        const ty = BOT_BELT_Y - CARD_H;
        let sqx = 1;
        let sqy = 1;
        if (it.landedAt !== undefined) {
          const ts = time - it.landedAt;
          if (ts < 0.5) {
            const osc = Math.cos(ts * Math.PI * 5.5) * Math.exp(-ts * 7.5);
            sqy = 1 - osc * 0.24;
            sqx = 1 + osc * 0.14;
          }
        }
        it.el.style.transformOrigin = "50% 100%";
        it.el.style.transform = `translate3d(${it.x - CARD_W / 2 + (it.x < 600 ? botEntryL : botEntryR)}px, ${ty}px, 0) scale(${BOT_SCALE * sqx}, ${BOT_SCALE * sqy})`;
        const arrived = dir > 0 ? it.x >= 372 : it.x <= 824;
        if (arrived) {
          absorbing.push({ el: it.el, spec: it.spec, x: it.x, t: 0, dir });
          itemsBot.splice(i, 1);
        }
      }

      /* Absorb gems into phone */
      for (let i = absorbing.length - 1; i >= 0; i--) {
        const a = absorbing[i];
        a.t += dt;
        const k = Math.min(1, a.t / 0.36);
        const ty = BOT_BELT_Y - CARD_H;
        a.el.style.transformOrigin = "50% 50%";
        a.el.style.transform = `translate3d(${a.x - CARD_W / 2 + a.dir * k * 56}px, ${ty - k * 48}px, 0) scale(${BOT_SCALE * (1 - k * 0.88)})`;
        a.el.style.setProperty("--m2-card-alpha", String(1 - k));
        if (k >= 1) {
          a.el.remove();
          absorbing.splice(i, 1);
          activeSpec = a.spec;
          renderPhone(true);
          phone.classList.remove("m2-phone-empty");
          phone.classList.remove("m2-flash");
          void phone.offsetWidth;
          phone.classList.add("m2-flash");
        }
      }

      /* Falling gems down drop chute */
      const landCY = BOT_BELT_Y - (CARD_H * BOT_SCALE) / 2 - 2;
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.vy += GRAVITY * dt;
        f.y += f.vy * dt;
        f.rot *= 1 - 2.6 * dt;
        const prog = Math.max(0, Math.min(1, (f.y - f.y0) / Math.max(1, landCY - f.y0)));
        const sc = 0.78 + (BOT_SCALE - 0.78) * prog;
        if (f.y >= landCY) {
          itemsBot.push({
            el: f.el,
            spec: f.spec,
            x: f.x,
            grabbed: false,
            dir: f.x < 600 ? 1 : -1,
            landedAt: time,
          });
          falling.splice(i, 1);
          continue;
        }
        f.el.style.transformOrigin = "50% 50%";
        f.el.style.transform = `translate3d(${f.x - CARD_W / 2}px, ${f.y - CARD_H / 2}px, 0) rotate(${f.rot}deg) scale(${sc})`;
      }

      /* Flung junk particles */
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.t += dt;
        p.vy += GRAVITY * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        const sc = p.s0 + (p.s1 - p.s0) * Math.min(1, p.t / 1.0);
        p.el.style.transformOrigin = "50% 50%";
        p.el.style.transform = `translate3d(${p.x - CARD_W / 2}px, ${p.y}px, 0) rotate(${p.rot}deg) scale(${sc})`;
        if (p.y > H + 120 || p.x < -160 || p.x > W + 160) {
          p.el.remove();
          particles.splice(i, 1);
        }
      }

      /* Belt tread & roller rotation */
      treadTop.style.backgroundPosition = `${beltTimeTop * TOP_SPEED}px 50%`;
      treadBotL.style.backgroundPosition = `${beltTimeBottom * BOT_SPEED}px 50%`;
      treadBotR.style.backgroundPosition = `${-beltTimeBottom * BOT_SPEED}px 50%`;
      for (const roll of rollers) {
        const beltTime = roll.channel === "top" ? beltTimeTop : beltTimeBottom;
        roll.el.style.transform = `rotate(${((beltTime * roll.speed) / roll.r) * (180 / Math.PI)}deg)`;
      }

      /* Raccoon brain */
      const targetLen = phase.name === "dive" ? GRAB_LEN : HOVER_LEN;
      raccoon.len += (targetLen - raccoon.len) * Math.min(1, dt * 8);

      let targetX = raccoon.x;
      let speed = 360;

      switch (phase.name) {
        case "patrol": {
          if (introT < 1) {
            targetX = 560;
            speed = 180;
          } else if (scrollOut > 0.15) {
            /* The crane is leaving the floor: finish any card already in hand,
               but do not start new inspections while the belts power down. */
            targetX = 560;
            speed = 260;
          } else {
            targetX = 560 + Math.sin(time * 0.65) * 160;
            speed = 150;
            if (time >= phase.until) {
              const nearbyJunk = itemsTop.filter((i) => !i.grabbed && Math.abs(i.x - raccoon.x) < 280);
              /* the frenzy IS the punctuation of the one-by-one tossing: after
                 each single rejection the odds of him snapping ramp (10% after
                 none, 30% after one, 60% after two, 90% after three) — never a
                 countable 1-2-3 pattern, but the audience never waits through
                 more than three singles for the payoff either */
              const frenzyOdds = [0.1, 0.3, 0.6, 0.9][Math.min(tossStreak, 3)];
              if (nearbyJunk.length >= 5 && time - lastFrenzy > 4 && Math.random() < frenzyOdds) {
                lastFrenzy = time;
                tossStreak = 0;
                /* cartoon dig: he plants himself in the pile and windmills —
                   a dozen listings go flying in half a second before he
                   settles on the one worth keeping */
                phase = { name: "frenzy", until: time + 0.6 + Math.random() * 0.2, nextFling: time };
              } else {
                const cand = pickCandidate();
                if (cand) {
                  cand.grabbed = true;
                  phase = { name: "track", item: cand };
                } else {
                  phase = { name: "patrol", until: time + 0.45 };
                }
              }
            }
          }
          break;
        }
        case "track": {
          targetX = phase.item.x;
          speed = 640;
          if (Math.abs(raccoon.x - targetX) < 14) {
            phase = { name: "dive", item: phase.item };
          }
          if (!itemsTop.includes(phase.item)) {
            phase = { name: "patrol", until: time + 0.5 };
          }
          break;
        }
        case "dive": {
          targetX = phase.item.x;
          speed = 580;
          if (Math.abs(raccoon.len - GRAB_LEN) < 3) {
            const idx = itemsTop.indexOf(phase.item);
            if (idx >= 0) {
              itemsTop.splice(idx, 1);
              phase.item.el.remove();
            }
            heldSpec = phase.item.spec;
            held.className = "m2-card";
            setCardContent(held, heldSpec, false);
            held.appendChild(scanline);
            held.style.display = "block";
            phase = { name: "hoist", item: phase.item, until: time + (heldSpec?.gem ? 0.3 : 0.18) };
          }
          break;
        }
        case "hoist": {
          if (time >= phase.until) {
            held.classList.add("m2-scanning");
            /* thrifting asymmetry: junk is recognized almost at a glance and
               tossed, gems earn a long careful scan — the rejection rhythm is
               quickfire, the keeper moments slow and deliberate */
            phase = { name: "inspect", item: phase.item, until: time + (heldSpec?.gem ? 0.72 : 0.22) };
          }
          break;
        }
        case "inspect": {
          if (time >= phase.until) {
            held.classList.remove("m2-scanning");
            scanned++;
            syncCounters();
            if (heldSpec?.gem) {
              /* Flip the card visually into its crisp approved gem polaroid before carrying */
              held.className = "m2-card m2-gem";
              setCardContent(held, heldSpec, true);
              const chuteX = raccoon.x < 600 ? 280 : 900;
              phase = { name: "carry", targetX: chuteX, until: time + 1.4 };
            } else {
              phase = { name: "fling" };
            }
          }
          break;
        }
        case "carry": {
          targetX = phase.targetX;
          speed = 460;
          if (Math.abs(raccoon.x - targetX) < 10 || time >= phase.until) {
            phase = { name: "release", until: time + 0.16 };
          }
          break;
        }
        case "fling": {
          raccoon.recoil = raccoon.vx >= 0 ? -8 : 8;
          if (heldSpec) fling(heldSpec);
          tossStreak += 1;
          held.style.display = "none";
          heldSpec = null;
          phase = { name: "retract", until: time + 0.24 + Math.random() * 0.24 };
          break;
        }
        case "release": {
          if (time >= phase.until && heldSpec) {
            const el = makeCard(heldSpec, true, true);
            el.style.zIndex = "22";
            const startCY = visualLen() + 108;
            el.style.transformOrigin = "50% 50%";
            el.style.transform = `translate3d(${raccoon.x - CARD_W / 2}px, ${startCY - CARD_H / 2}px, 0) rotate(${raccoon.sway * 1.2}deg) scale(0.78)`;
            machine.appendChild(el);
            const dropX = raccoon.x < 600 ? Math.min(raccoon.x, 356) : Math.max(raccoon.x, 836);
            falling.push({
              el,
              spec: heldSpec,
              x: dropX,
              y: startCY,
              y0: startCY,
              vy: 20,
              rot: raccoon.sway * 1.2,
            });
            held.style.display = "none";
            heldSpec = null;
            gems++;
            syncCounters();
            phase = { name: "retract", until: time + 0.8 + Math.random() * 0.6 };
          }
          break;
        }
        case "frenzy": {
          targetX = raccoon.x;
          speed = 0;
          if (time >= phase.nextFling) {
            const near = itemsTop
              .filter((i) => !i.grabbed && Math.abs(i.x - raccoon.x) < 280)
              .sort((a, b) => Math.abs(a.x - raccoon.x) - Math.abs(b.x - raccoon.x))[0];
            if (near) {
              const idx = itemsTop.indexOf(near);
              if (idx >= 0) {
                itemsTop.splice(idx, 1);
                const beltY = TOP_BELT_Y - (near.h ?? CARD_H) + (near.sink ?? 0);
                near.el.remove();
                scanned++;
                syncCounters();
                fling(near.spec, near.x, beltY, true);
                raccoon.recoil = (Math.random() < 0.5 ? -1 : 1) * 9;
              }
            }
            phase.nextFling = time + 0.048 + Math.random() * 0.03;
          }
          if (time >= phase.until) {
            /* the punchline after the chaos: the very next thing he touches
               should be a keeper if one is anywhere in reach */
            preferGemOnce = true;
            phase = { name: "retract", until: time + 0.3 };
          }
          break;
        }
        case "retract": {
          targetX = 560;
          speed = 260;
          if (time >= phase.until) {
            phase = { name: "patrol", until: time + 0.25 };
          }
          break;
        }
      }

      const dx = targetX - raccoon.x;
      const step = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
      raccoon.x += step;
      raccoon.vx = step / Math.max(dt, 0.001);

      const targetSway = Math.max(-5, Math.min(5, -raccoon.vx * 0.009));
      raccoon.swayV += (targetSway - raccoon.sway) * dt * 8;
      raccoon.swayV *= 1 - 3.6 * dt;
      raccoon.sway += raccoon.swayV * dt * 8;

      const leanTarget =
        phase.name === "track" || phase.name === "dive" || phase.name === "carry"
          ? Math.max(-12, Math.min(12, raccoon.vx * 0.032))
          : phase.name === "inspect"
            ? 5
            : 0;
      if (phase.name === "frenzy") {
        /* cartoon windmill: the whole body blur-rocking side to side while
           listings fountain out of the pile */
        raccoon.bodyRot = Math.sin(time * 34) * 11;
      } else {
        raccoon.bodyRot += (leanTarget - raccoon.bodyRot) * Math.min(1, dt * 6);
      }
      raccoon.recoil *= 1 - 6 * dt;

      setRigTransform();
      syncColorHole();
    };

    setRigTransform();
    syncColorHole();
    raf = requestAnimationFrame(tick);
    requestAnimationFrame(() => {
      machine.classList.add("m2-live-ready");
      poster?.classList.add("m2-poster-ceded");
    });

    return () => {
      dismissInspection();
      noirClip.remove();
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(captionTimer);
      machine.classList.remove("m2-live-ready");
      poster?.classList.remove("m2-poster-ceded");
      document.documentElement.classList.remove("m2-crane-live");
      document.documentElement.style.setProperty("--crane-x", "-100px");
    };
  }, [reduced]);

  const beltTy = TOP_BELT_Y - CARD_H;
  const botTy = BOT_BELT_Y - CARD_H;
  const staticCard = (
    sp: Spec,
    x: number,
    y: number,
    scale: number,
    judgedGem: boolean,
    extra?: CSSProperties
  ) => (
    <div
      key={`${sp.id}-${x}-${y}`}
      className={judgedGem ? "m2-card m2-gem" : "m2-card"}
      style={{
        transform: `translate3d(${x - CARD_W / 2}px, ${y}px, 0) scale(${scale})`,
        transformOrigin: "50% 100%",
        ...extra,
      }}
      dangerouslySetInnerHTML={{ __html: cardInnerHTML(sp, judgedGem) }}
    />
  );

  return (
    <div className="m2-wrap" ref={wrapRef}>
      <div className="m2-machine m2-poster-machine" key="poster" ref={posterRef} aria-hidden={!reduced}>
        <div className="m2-floor">
          <div className="m2-chute m2-chute-l"><div className="m2-chute-label">↓ keepers</div></div>
          <div className="m2-chute m2-chute-r"><div className="m2-chute-label">↓ keepers</div></div>
          <div className="m2-rail-marks">
            <span>01 // watch</span>
            <span>02 // judge</span>
            <span>03 // alert</span>
          </div>
        </div>
        <div className="m2-belt m2-bt"><div className="m2-belt-tread" /></div>
        <div className="m2-belt m2-bb1"><div className="m2-belt-tread" /></div>
        <div className="m2-belt m2-bb2"><div className="m2-belt-tread" /></div>

        <div className="m2-rig-clip">
          <div className="m2-rig" style={{ transform: "translate3d(560px, 0, 0)" }}>
            <div className="m2-pendulum">
              <div className="m2-wire" style={{ height: 18 }} />
              <div
                className="m2-raccoon"
                style={{ width: RACCOON_RENDER_W, transform: `translate3d(${-RACCOON_RENDER_W * RACCOON_GRIP_X}px, ${12 - RACCOON_LIFT}px, 0)` }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/mascot/raccoon-pawsup-520.webp" alt="Raccoon reaching up with both paws to inspect free listings" />
              </div>
            </div>
          </div>
        </div>

        {/* boot entrance: the poster's cards ride in on their belts — the top
            stream sweeps in from the left with the top belt, the bottom gem
            converges from its belt's outer edge. distances match the belts so
            cards look placed on the arriving conveyor. */}
        {[54, 146, 238, 330, 422, 698, 790, 882, 974, 1066].map((x, i) =>
          staticCard(JUNK[i % JUNK.length], x, beltTy, TOP_SCALE, false, { "--m2-entry-x": "-1300px" } as CSSProperties)
        )}
        {staticCard(GEMS[3], 900, 260, 0.92, true, { transformOrigin: "50% 50%", zIndex: 22, "--m2-entry-x": "-1300px" } as CSSProperties)}
        {staticCard(GEMS[4], 295, botTy, BOT_SCALE, true, { zIndex: 22, "--m2-entry-x": "-450px" } as CSSProperties)}

        {/* counter hidden — redundant with the phone UI, kept for possible return
        <div className="m2-counter">
          <div className="m2-counter-live"><span className="m2-live-dot" /><span>live</span></div>
          <div className="m2-counter-group">
            <span className="m2-counter-label">scanned</span>
            <span className="m2-counter-val m2-scan">094</span>
          </div>
          <div className="m2-counter-group">
            <span className="m2-counter-label">worth your time</span>
            <span className="m2-counter-val m2-gems">03</span>
          </div>
        </div>
        */}


        <div className="m2-phone">
          <div className="m2-phone-screen">
            <div className="m2-phone-island" />
            <div className="m2-phone-idle"><i /><span>scanning the stream…</span></div>
            <div className="m2-phone-header">
              <span className="m2-phone-ratio"><span>94 scanned · 3 worth it</span><i /></span>
            </div>
            <div className="m2-keeper-card">
              <div className="m2-kc-thumb" style={{ backgroundImage: `url("${GEMS[1].img}")` }}>
                <QualityMeter score={GEMS[1].score} />
              </div>
              <div className="m2-kc-body">
                <div className="m2-kc-heading">
                  <div className="m2-kc-title">{GEMS[1].title}</div>
                  <span className="m2-kc-value">FREE</span>
                </div>
                <div className="m2-kc-meta"><i /><span>{GEMS[1].distance} · verified 40s ago</span></div>
                <div className="m2-kc-receipt">
                  <span className="m2-kc-receipt-label">worth it because</span>
                  <div className="m2-kc-verdict">{GEMS[1].verdict}</div>
                </div>
              </div>
              <div className="m2-kc-actions">
                <span className="m2-kc-btn m2-kc-btn-claim">Claim it</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="m2-machine m2-live-machine" key="anim" ref={machineRef} />
    </div>
  );
}
