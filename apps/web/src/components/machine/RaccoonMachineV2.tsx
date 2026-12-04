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
/* horizontal/vertical grip point: fraction of sprite width/height where the
   crane wire meets the raised high paw, so the raccoon reads as dangling by
   one paw rather than floating next to the wire */
const RACCOON_GRIP_X = 0.46;
const RACCOON_GRIP_Y = 0.06;
/* vertical anchor: how far above the wire end the grip hangs, in machine
   units — constant across sprite sizes, so scaling the raccoon up extends
   him downward without moving his head */
const RACCOON_HANG = 80;
const RACCOON_LIFT = RACCOON_RENDER_W * RACCOON_IMG_RATIO * RACCOON_GRIP_Y + RACCOON_HANG;
/* how deep the crane wire dives into the sprite, as a fraction of its rendered
   height — deep enough that the tip stays buried inside the raised forearm,
   so the wire reads as gripped in the paw even mid-sway */
const RACCOON_WIRE_BURIAL = 0.3;

const TOP_BELT_Y = 148;
const TOP_SPEED = 128;
const TOP_SCALE = 0.64;
/* edge-to-edge stream spacing: visual card width minus 1 unit overlap */
const STREAM_SPACING = CARD_W * TOP_SCALE - 1;
const BOT_BELT_Y = 486;
const BOT_SPEED = 26;
const BOT_SCALE = 2.0;

const HOVER_LEN = 12;
const GRAB_LEN = 28;
const GRAVITY = 1550;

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
  return `<img class="m2-card-img" src="${s.img}" alt="" draggable="false" loading="lazy"/>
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
  | { name: "retract"; until: number };

export default function RaccoonMachineV2() {
  const wrapRef = useRef<HTMLDivElement>(null);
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

  /* Responsive scaling for the static reduced-motion poster too */
  useEffect(() => {
    if (!reduced) return;
    const wrap = wrapRef.current;
    const machine = machineRef.current;
    if (!wrap || !machine) return;
    const resize = () => {
      machine.style.transform = `scale(${wrap.clientWidth / W})`;
      const rect = machine.getBoundingClientRect();
      const scale = rect.width / W;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty("--crane-x", `${rect.left + window.scrollX + 560 * scale}px`);
      rootStyle.setProperty("--crane-wire-h", `${Math.max(0, rect.top + window.scrollY - 6)}px`);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      document.documentElement.style.setProperty("--crane-x", "-100px");
    };
  }, [reduced]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const machine = machineRef.current;
    if (!wrap || !machine || reduced) return;

    machine.innerHTML = "";
    machine.style.pointerEvents = "auto";

    const noirOverlay = document.createElement("div");
    noirOverlay.className = "m2-noir-overlay";
    document.body.appendChild(noirOverlay);

    const resize = () => {
      machine.style.transform = `scale(${wrap.clientWidth / W})`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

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
    const rollers: { el: HTMLDivElement; r: number; speed: number }[] = [];
    const beltConfs = [
      { cls: "m2-bt", h: 16, speed: TOP_SPEED, ends: [] as number[] },
      { cls: "m2-bb1", h: 18, speed: BOT_SPEED, ends: [1] as number[] },
      { cls: "m2-bb2", h: 18, speed: -BOT_SPEED, ends: [0, 1] as number[] },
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
        rollers.push({ el: roll, r: d / 2, speed: conf.speed });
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
    phone.className = "m2-phone";
    phone.innerHTML = `
      <div class="m2-phone-screen">
        <div class="m2-phone-island"></div>
        <div class="m2-phone-header">
          <span class="m2-phone-brand">hoardr</span>
          <span class="m2-phone-ratio"><i></i><span class="m2-pr-text">94 scanned · 3 worth your time</span></span>
        </div>
        <div class="m2-keeper-card" role="button" tabindex="0" aria-label="Inspect keeper in bullet time">
          <div class="m2-kc-thumb">
            <span class="m2-kc-free">FREE</span>
            ${qualityMeterHTML(GEMS[1].score)}
          </div>
          <div class="m2-kc-body">
            <div class="m2-kc-heading">
              <div class="m2-kc-title"></div>
              <span class="m2-kc-value"><em>est</em><span class="m2-kc-value-text"></span></span>
            </div>
            <div class="m2-kc-meta"><i></i><span class="m2-kc-meta-text"></span></div>
            <div class="m2-kc-receipt">
              <span class="m2-kc-receipt-label">worth it because</span>
              <div class="m2-kc-verdict"></div>
            </div>
          </div>
          <div class="m2-kc-actions">
            <span class="m2-kc-btn m2-kc-btn-claim">Claim it</span>
            <span class="m2-kc-btn m2-kc-btn-receipt">Receipt</span>
          </div>
        </div>
      </div>`;
    machine.appendChild(phone);

    const prText = phone.querySelector<HTMLSpanElement>(".m2-pr-text")!;
    const keeperCardEl = phone.querySelector<HTMLDivElement>(".m2-keeper-card")!;
    const kcThumb = phone.querySelector<HTMLDivElement>(".m2-kc-thumb")!;
    const kcQuality = phone.querySelector<HTMLSpanElement>(".m2-kc-quality")!;
    const kcQualityFill = phone.querySelector<SVGPathElement>(".m2-kc-quality-fill")!;
    const kcQualityNeedle = phone.querySelector<SVGLineElement>(".m2-kc-quality-needle")!;
    const kcTitle = phone.querySelector<HTMLDivElement>(".m2-kc-title")!;
    const kcValue = phone.querySelector<HTMLSpanElement>(".m2-kc-value-text")!;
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
    const itemsTop: Item[] = [];
    const itemsBot: Item[] = [];
    const falling: Falling[] = [];
    const particles: Particle[] = [];
    const absorbing: Absorbing[] = [];
    let scanned = 94;
    let gems = 3;
    let inspectOpen = false;

    let activeSpec: Spec = GEMS[1];

    const scanSummary = () => `${scanned} scanned · ${gems} worth your time`;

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
      kcValue.textContent = activeSpec.estValue;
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
    let colorHoleProbes: HTMLDivElement[] = [];

    const removeColorHole = () => {
      for (const probe of colorHoleProbes) probe.remove();
      colorHoleProbes = [];
      colorHoleSource = null;
      noirOverlay.style.clipPath = "";
    };

    const probeCenter = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };

    const syncColorHole = () => {
      if (!colorHoleSource || colorHoleProbes.length !== 3) return;
      if (!colorHoleSource.isConnected) {
        removeColorHole();
        return;
      }

      /* the keeper card is axis-aligned — measure its viewport rect directly.
         (the probe-matrix approach anchored to the wrong origin because the
         card isn't a positioned element) */
      const r = colorHoleSource.getBoundingClientRect();
      const pt = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
      const vw = window.innerWidth.toFixed(2);
      const vh = window.innerHeight.toFixed(2);
      noirOverlay.style.clipPath = `path(evenodd, "M0 0L${vw} 0L${vw} ${vh}L0 ${vh}Z M${pt(r.left, r.top)}L${pt(r.right, r.top)}L${pt(r.right, r.bottom)}L${pt(r.left, r.bottom)}Z")`;
    };

    const attachColorHole = (el: HTMLElement) => {
      removeColorHole();
      const source = el;
      colorHoleSource = source;
      const makeProbe = (x: number, y: number) => {
        const probe = document.createElement("div");
        probe.style.cssText = `position:absolute;left:${x - 0.5}px;top:${y - 0.5}px;width:1px;height:1px;opacity:0;pointer-events:none;`;
        source.appendChild(probe);
        return probe;
      };
      colorHoleProbes = [makeProbe(0, 0), makeProbe(1, 0), makeProbe(0, 1)];
      syncColorHole();
    };

    const dismissInspection = () => {
      machine.classList.remove("m2-bullet-time");
      noirOverlay.classList.remove("m2-noir-on");
      removeColorHole();
      inspectOpen = false;
      keeperCardEl.setAttribute("aria-pressed", "false");
    };

    const openInspection = () => {
      dismissInspection();
      inspectOpen = true;
      machine.classList.add("m2-bullet-time");
      noirOverlay.classList.add("m2-noir-on");
      keeperCardEl.setAttribute("aria-pressed", "true");
      attachColorHole(keeperCardEl);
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

    /* Held card lives in unclipped foreground so it cleanly clears the top belt */
    const held = makeCard(GEMS[0], false, false);
    held.style.display = "none";
    held.style.zIndex = "26";
    const scanline = document.createElement("div");
    scanline.className = "m2-scanline";
    held.appendChild(scanline);
    machine.appendChild(held);

    let heldSpec: Spec | null = JUNK[1];
    setCardContent(held, JUNK[1], false);
    held.appendChild(scanline);
    held.style.display = "block";
    held.classList.add("m2-scanning");

    let phase: Phase = {
      name: "inspect",
      item: { el: held, spec: JUNK[1], x: 560, grabbed: true },
      until: 0.75,
    };

    const publishCrane = () => {
      const rect = machine.getBoundingClientRect();
      const scale = rect.width / W;
      const docX = rect.left + window.scrollX + raccoon.x * scale;
      const machineTop = rect.top + window.scrollY;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty("--crane-x", `${docX}px`);
      const raccoonTop = machineTop + (raccoon.len - RACCOON_LIFT) * scale;
      const burial = RACCOON_RENDER_W * RACCOON_IMG_RATIO * RACCOON_WIRE_BURIAL * scale;
      rootStyle.setProperty("--crane-wire-h", `${Math.max(0, raccoonTop - 8 + burial)}px`);
      rootStyle.setProperty("--crane-sway", `${raccoon.sway}deg`);
    };

    const setRigTransform = () => {
      publishCrane();
      rig.style.transform = `translate3d(${raccoon.x}px, 0px, 0)`;
      const rect = machine.getBoundingClientRect();
      const scale = rect.width / W;
      /* trolley pivot: the car hangs ~12px below the top rail in document
         space — express it in machine units above the machine's top edge */
      const pivotY = (12 - (rect.top + window.scrollY)) / scale;
      pendulum.style.transformOrigin = `0px ${pivotY}px`;
      pendulum.style.transform = `rotate(${raccoon.sway}deg)`;
      wire.style.height = `${Math.max(0, raccoon.len - RACCOON_LIFT + 4)}px`;
      rac.style.transform = `translate3d(${-RACCOON_RENDER_W * RACCOON_GRIP_X}px, ${raccoon.len - RACCOON_LIFT}px, 0) rotate(${raccoon.bodyRot + raccoon.recoil}deg)`;
      if (heldSpec) {
        const holdY = raccoon.len + 74;
        held.style.transform = `translate3d(${raccoon.x - CARD_W / 2}px, ${holdY}px, 0) rotate(${raccoon.sway * 1.4}deg) scale(0.76)`;
      }
    };

    const fling = (s: Spec) => {
      const el = makeCard(s, false, false);
      const dir = Math.random() < 0.5 ? -1 : 1;
      const toward = Math.random() < 0.45;
      el.style.zIndex = toward ? "29" : "14";
      el.style.transformOrigin = "50% 50%";
      el.style.transform = `translate3d(${raccoon.x - CARD_W / 2}px, ${raccoon.len + 80}px, 0) scale(0.74)`;
      machine.appendChild(el);
      particles.push({
        el,
        x: raccoon.x,
        y: raccoon.len + 80,
        vx: dir * (260 + Math.random() * 240),
        vy: -(390 + Math.random() * 220),
        rot: 0,
        vr: dir * (500 + Math.random() * 640),
        s0: 0.74,
        s1: toward ? 1.45 : 0.3,
        t: 0,
      });
    };

    const pickCandidate = (): Item | null => {
      const window_ = itemsTop.filter((i) => !i.grabbed && i.x > 210 && i.x < 900);
      if (!window_.length) return null;
      const gemsAvail = window_.filter((i) => i.spec.gem);
      if (gemsAvail.length && Math.random() < 0.78) {
        return gemsAvail[Math.floor(Math.random() * gemsAvail.length)];
      }
      return window_[Math.floor(Math.random() * window_.length)];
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

    /* ----- choreographed opening frame ----- */
    {
      let sx = 42;
      while (sx < W + CARD_W) {
        const sp = drawSpec();
        const el = makeCard(sp, false, true);
        const v = streamVariant();
        applyVariant(el, v);
        streamClip.appendChild(el);
        itemsTop.push({ el, spec: sp, x: sx, grabbed: false, w: v.w, h: v.h, rot: v.rot, sink: v.sink, sc: v.sc });
        /* spacing tighter than the card width — cards overlap like a jumbled pile */
        sx += v.w * TOP_SCALE * (0.3 + Math.random() * 0.18);
      }
    }
    /* One gem actively riding in on left bottom belt */
    {
      const g = GEMS[4];
      const el = makeCard(g, true, true);
      el.style.zIndex = "22";
      machine.appendChild(el);
      itemsBot.push({ el, spec: g, x: 295, grabbed: false, dir: 1, landedAt: -1 });
    }
    /* One gem actively falling cleanly down the right drop chute */
    {
      const g = GEMS[3];
      const el = makeCard(g, true, true);
      el.style.zIndex = "22";
      machine.appendChild(el);
      falling.push({ el, spec: g, x: 900, y: 270, y0: 150, vy: 210, rot: -5 });
    }

    /* ----- main animation loop ----- */
    let last = performance.now();
    let time = 0;
    let timeScale = 1;
    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.05) dt = 0.05;
      const targetTimeScale = inspectOpen ? 0.14 : 1;
      timeScale += (targetTimeScale - timeScale) * Math.min(1, dt * 7);
      dt *= timeScale;
      time += dt;

      /* Spawn continuous stream on top belt — each card exactly adjacent to the last */
      const newest = itemsTop.length
        ? itemsTop.reduce((a, b) => (a.x < b.x ? a : b))
        : null;
      const newestEdge = newest ? newest.x + ((newest.w ?? CARD_W) * TOP_SCALE) / 2 : 9999;
      if (newestEdge > 0) {
        const s = drawSpec();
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

      /* Move top belt items */
      for (let i = itemsTop.length - 1; i >= 0; i--) {
        const it = itemsTop[i];
        if (it.grabbed) continue;
        it.x += TOP_SPEED * dt;
        const cw = it.w ?? CARD_W;
        const ch = it.h ?? CARD_H;
        const ty = TOP_BELT_Y - ch + (it.sink ?? 0);
        it.el.style.transform = `translate3d(${it.x - cw / 2}px, ${ty}px, 0) rotate(${it.rot ?? 0}deg) scale(${it.sc ?? TOP_SCALE})`;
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
        it.x += BOT_SPEED * dt * dir;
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
        it.el.style.transform = `translate3d(${it.x - CARD_W / 2}px, ${ty}px, 0) scale(${BOT_SCALE * sqx}, ${BOT_SCALE * sqy})`;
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
        a.el.style.opacity = String(1 - k);
        if (k >= 1) {
          a.el.remove();
          absorbing.splice(i, 1);
          activeSpec = a.spec;
          renderPhone(true);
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
      treadTop.style.backgroundPosition = `${time * TOP_SPEED}px 50%`;
      treadBotL.style.backgroundPosition = `${time * BOT_SPEED}px 50%`;
      treadBotR.style.backgroundPosition = `${-time * BOT_SPEED}px 50%`;
      for (const roll of rollers) {
        roll.el.style.transform = `rotate(${((time * roll.speed) / roll.r) * (180 / Math.PI)}deg)`;
      }

      /* Raccoon brain */
      const targetLen = phase.name === "dive" ? GRAB_LEN : HOVER_LEN;
      raccoon.len += (targetLen - raccoon.len) * Math.min(1, dt * 8);

      let targetX = raccoon.x;
      let speed = 360;

      switch (phase.name) {
        case "patrol": {
          targetX = 560 + Math.sin(time * 0.65) * 160;
          speed = 150;
          if (time >= phase.until) {
            const cand = pickCandidate();
            if (cand) {
              cand.grabbed = true;
              phase = { name: "track", item: cand };
            } else {
              phase = { name: "patrol", until: time + 0.7 };
            }
          }
          break;
        }
        case "track": {
          targetX = phase.item.x;
          speed = 540;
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
          speed = 480;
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
            phase = { name: "hoist", item: phase.item, until: time + 0.3 };
          }
          break;
        }
        case "hoist": {
          if (time >= phase.until) {
            held.classList.add("m2-scanning");
            phase = { name: "inspect", item: phase.item, until: time + 0.52 };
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
          held.style.display = "none";
          heldSpec = null;
          phase = { name: "retract", until: time + 0.85 + Math.random() * 0.7 };
          break;
        }
        case "release": {
          if (time >= phase.until && heldSpec) {
            const el = makeCard(heldSpec, true, true);
            el.style.zIndex = "22";
            const startCY = raccoon.len + 108;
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
            phase = { name: "retract", until: time + 1.0 + Math.random() * 0.8 };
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
      raccoon.bodyRot += (leanTarget - raccoon.bodyRot) * Math.min(1, dt * 6);
      raccoon.recoil *= 1 - 6 * dt;

      setRigTransform();
      syncColorHole();
    };

    setRigTransform();
    syncColorHole();
    raf = requestAnimationFrame(tick);

    return () => {
      dismissInspection();
      noirOverlay.remove();
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(captionTimer);
      document.documentElement.style.setProperty("--crane-x", "-100px");
    };
  }, [reduced]);

  if (reduced) {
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
        <div className="m2-machine" key="poster" ref={machineRef}>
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

          {[54, 146, 238, 330, 422, 698, 790, 882, 974, 1066].map((x, i) =>
            staticCard(JUNK[i % JUNK.length], x, beltTy, TOP_SCALE, false)
          )}
          {staticCard(GEMS[3], 900, 260, 0.92, true, { transformOrigin: "50% 50%", zIndex: 22 })}
          {staticCard(GEMS[4], 295, botTy, BOT_SCALE, true, { zIndex: 22 })}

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
              <div className="m2-phone-header">
                <span className="m2-phone-brand">hoardr</span>
                <span className="m2-phone-ratio"><i /><span>94 scanned · 3 worth your time</span></span>
              </div>
              <div className="m2-keeper-card">
                <div className="m2-kc-thumb" style={{ backgroundImage: `url("${GEMS[1].img}")` }}>
                  <span className="m2-kc-free">FREE</span>
                  <QualityMeter score={GEMS[1].score} />
                </div>
                <div className="m2-kc-body">
                  <div className="m2-kc-heading">
                    <div className="m2-kc-title">{GEMS[1].title}</div>
                    <span className="m2-kc-value"><em>est</em><span>{GEMS[1].estValue}</span></span>
                  </div>
                  <div className="m2-kc-meta"><i /><span>{GEMS[1].distance} · verified 40s ago</span></div>
                  <div className="m2-kc-receipt">
                    <span className="m2-kc-receipt-label">worth it because</span>
                    <div className="m2-kc-verdict">{GEMS[1].verdict}</div>
                  </div>
                </div>
                <div className="m2-kc-actions">
                  <span className="m2-kc-btn m2-kc-btn-claim">Claim it</span>
                  <span className="m2-kc-btn m2-kc-btn-receipt">Receipt</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="m2-wrap" ref={wrapRef}>
      <div className="m2-machine" key="anim" ref={machineRef} />
    </div>
  );
}
