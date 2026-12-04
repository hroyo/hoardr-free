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
const RACCOON_W = 162;

const TOP_BELT_Y = 148;
const TOP_SPEED = 92;
const TOP_SCALE = 0.64;
const BOT_BELT_Y = 486;
const BOT_SPEED = 26;
const BOT_SCALE = 1.06;

const HOVER_LEN = 12;
const GRAB_LEN = 28;
const GRAVITY = 1550;

interface Spec {
  id: number;
  title: string;
  shortLabel: string;
  kind: string;
  verdict: string;
  score: number;
  distance: string;
  estValue: string;
  gem: boolean;
}

let specId = 0;
function spec(
  title: string,
  shortLabel: string,
  kind: string,
  verdict: string,
  score: number,
  gem: boolean,
  distance = "1.2 mi",
  estValue = "$0"
): Spec {
  return { id: specId++, title, shortLabel, kind, verdict, score, distance, estValue, gem };
}

const JUNK: Spec[] = [
  spec("couch — must go TODAY", "FREE COUCH", "couch", "smells like regret and cat", 12, false),
  spec("free dirt", "FREE DIRT", "lamp", "it is, in fact, dirt", 2, false),
  spec("partially working microwave", "MICROWAVE", "monitor", "the wrong kind of partially", 18, false),
  spec("one rollerblade (left)", "1 SKATE", "chair", "there is one (1) rollerblade", 8, false),
  spec("mystery cables, box of", "CABLES", "monitor", "usb 1.0. all of them.", 22, false),
  spec("bean bag chair, suspicious", "BEAN BAG", "chair", "the suspicion is warranted", 15, false),
  spec("broken treadmill — great project", "TREADMILL", "table", "the project is a treadmill", 11, false),
  spec("VHS tapes, 200+, no rewinder", "200 VHS", "monitor", "unrewound. all of them.", 6, false),
  spec("fish tank, slight leak", "FISH TANK", "table", "'slight'", 9, false),
  spec("tv stand for tv i no longer have", "TV STAND", "table", "solving a problem nobody has", 14, false),
  spec("cordless phone (corded)", "PHONE", "monitor", "a lie in listing form", 5, false),
  spec("exercise bike, clothes rack era", "BIKE", "bike", "already performing its final function", 16, false),
  spec("rug, needs love (and cleaning)", "FREE RUG", "chair", "love cannot fix this", 10, false),
  spec("king mattress, minor stains", "MATTRESS", "couch", "the stains are not minor", 3, false),
  spec("printer, works sometimes", "PRINTER", "monitor", "'sometimes' load-bearing", 13, false),
  spec("lava lamp, no lava", "NO-LAVA", "lamp", "just lamp", 7, false),
  spec("ski boot, single", "1 BOOT", "chair", "the mountain keeps the other", 4, false),
  spec("CRT monitor, 40 lbs of glass", "CRT 40LB", "monitor", "a hernia with a screen", 8, false),
  spec("futon frame, some assembly required", "FUTON", "couch", "disassembly also required", 12, false),
  spec("ping pong table, one leg short", "PING PONG", "table", "playing uphill since 2019", 10, false),
];

const GEMS: Spec[] = [
  spec("teak desk lamp, minor scratch", "TEAK LAMP", "lamp", "worth the drive across town. probably two towns.", 91, true, "0.6 mi", "$130"),
  spec("herman miller aeron, needs love", "AERON CHAIR", "chair", "a $1,200 chair someone is tired of looking at", 95, true, "1.1 mi", "$650"),
  spec("leica m3, sticky shutter", "LEICA M3", "camera", "a $40 fix on a $900 body", 93, true, "1.4 mi", "$900"),
  spec("acoustic guitar, one string shy", "ACOUSTIC", "guitar", "strings cost $8. the guitar does not.", 89, true, "0.9 mi", "$240"),
  spec("cast iron set, surface rust", "CAST IRON", "skillet", "one reseasoning away from heirloom", 90, true, "0.8 mi", "$140"),
  spec("mechanical keyboard, needs a clean", "MECH BOARD", "keyboard", "crumbs are free too, technically", 87, true, "0.5 mi", "$160"),
];

/* ---------- editorial collage card art ---------- */

function artURI(s: Spec, judgedGem: boolean): string {
  const bg = judgedGem ? "#faf7f0" : "#ddd7c8";
  const headerBg = judgedGem ? "#f0eadc" : "#cfc8b7";
  const ink = judgedGem ? "#111318" : "#2b2722";
  const wash = judgedGem
    ? ({
      lamp: "#e39a4b",
      chair: "#5e8c7a",
      camera: "#6a7994",
      guitar: "#d68443",
      skillet: "#4b5563",
      keyboard: "#5a6b8c",
    }[s.kind] ?? "#d68443")
    : "#b8b0a0";

  const shapes: Record<string, string> = {
    couch: `
      <rect x="20" y="39" width="92" height="22" rx="6" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <rect x="26" y="29" width="38" height="16" rx="5" fill="${bg}" stroke="${ink}" stroke-width="2"/>
      <rect x="66" y="31" width="38" height="14" rx="5" fill="${bg}" stroke="${ink}" stroke-width="2"/>
      <line x1="30" y1="61" x2="26" y2="70" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="102" y1="61" x2="106" y2="70" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`,
    chair: `
      <path d="M46 21 C46 17 86 17 86 21 L82 44 L50 44 Z" fill="${wash}" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/>
      <rect x="44" y="45" width="44" height="8" rx="3" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
      <line x1="66" y1="53" x2="66" y2="66" stroke="${ink}" stroke-width="2.6"/>
      <path d="M48 69 L66 64 L84 69" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="48" cy="70" r="2.2" fill="${ink}"/><circle cx="84" cy="70" r="2.2" fill="${ink}"/>`,
    lamp: `
      <polygon points="48,40 84,40 76,20 56,20" fill="${wash}" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="66" y1="40" x2="66" y2="64" stroke="${ink}" stroke-width="2.6"/>
      <ellipse cx="66" cy="66" rx="18" ry="4.5" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
      <line x1="59" y1="40" x2="59" y2="48" stroke="${ink}" stroke-width="1.6"/>
      <circle cx="59" cy="49" r="2" fill="${ink}"/>`,
    monitor: `
      <rect x="34" y="21" width="64" height="39" rx="4" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <rect x="41" y="27" width="50" height="27" rx="2" fill="${bg}" stroke="${ink}" stroke-width="1.8"/>
      <line x1="46" y1="33" x2="62" y2="33" stroke="${ink}" stroke-width="1.6" opacity="0.45"/>
      <rect x="58" y="60" width="16" height="6" fill="${ink}"/>
      <line x1="46" y1="68" x2="86" y2="68" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`,
    camera: `
      <rect x="30" y="29" width="72" height="38" rx="5" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <rect x="42" y="22" width="22" height="7" rx="2" fill="${bg}" stroke="${ink}" stroke-width="2"/>
      <circle cx="68" cy="48" r="14" fill="${bg}" stroke="${ink}" stroke-width="2.2"/>
      <circle cx="68" cy="48" r="7.5" fill="${ink}"/>
      <circle cx="65" cy="45" r="2.2" fill="#fff"/>
      <circle cx="42" cy="39" r="3" fill="${bg}" stroke="${ink}" stroke-width="1.5"/>`,
    guitar: `
      <ellipse cx="44" cy="49" rx="19" ry="16" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <ellipse cx="62" cy="49" rx="12" ry="11" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <circle cx="52" cy="49" r="6" fill="${ink}"/>
      <rect x="70" y="45" width="34" height="7" rx="1.5" fill="${bg}" stroke="${ink}" stroke-width="2"/>
      <rect x="102" y="42" width="11" height="13" rx="2" fill="${wash}" stroke="${ink}" stroke-width="2"/>
      <line x1="40" y1="49" x2="102" y2="49" stroke="${ink}" stroke-width="1.2" opacity="0.5"/>`,
    skillet: `
      <ellipse cx="52" cy="47" rx="26" ry="17" fill="${wash}" stroke="${ink}" stroke-width="2.4"/>
      <ellipse cx="52" cy="47" rx="19" ry="11.5" fill="#2c323d" stroke="${ink}" stroke-width="1.6"/>
      <path d="M77 44 L108 42 C111 42 111 51 108 51 L77 50 Z" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <circle cx="101" cy="46.5" r="2" fill="${bg}"/>`,
    keyboard: `
      <rect x="20" y="31" width="92" height="32" rx="4" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <rect x="26" y="37" width="11" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="40" y="37" width="11" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="54" y="37" width="11" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="68" y="37" width="11" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="82" y="37" width="24" height="6" rx="1" fill="#54ee7a" stroke="${ink}" stroke-width="1.3"/>
      <rect x="26" y="47" width="16" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="45" y="47" width="42" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>
      <rect x="90" y="47" width="16" height="6" rx="1" fill="${bg}" stroke="${ink}" stroke-width="1.3"/>`,
    bike: `
      <circle cx="38" cy="54" r="14" fill="none" stroke="${ink}" stroke-width="2.4"/>
      <circle cx="94" cy="54" r="14" fill="none" stroke="${ink}" stroke-width="2.4"/>
      <path d="M38 54 L60 32 L82 32 L94 54 M60 32 L64 54 L38 54 M82 32 L88 26 L96 26" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="54" y1="31" x2="66" y2="31" stroke="${ink}" stroke-width="2.8" stroke-linecap="round"/>`,
    table: `
      <rect x="22" y="33" width="88" height="9" rx="2" fill="${wash}" stroke="${ink}" stroke-width="2.2"/>
      <rect x="34" y="42" width="64" height="8" fill="${bg}" stroke="${ink}" stroke-width="1.8"/>
      <circle cx="66" cy="46" r="1.8" fill="${ink}"/>
      <line x1="30" y1="42" x2="26" y2="69" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="102" y1="42" x2="106" y2="69" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`,
  };

  const badge = judgedGem
    ? `<rect x="96" y="6" width="30" height="14" rx="7" fill="#54ee7a" stroke="#111318" stroke-width="1.2"/>
       <text x="111" y="16" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="#000">${s.score}</text>`
    : `<text x="124" y="14" text-anchor="end" font-family="monospace" font-size="7.5" font-weight="700" fill="${ink}" opacity="0.55">CL·FREE</text>`;

  const footer = judgedGem
    ? `<rect x="0" y="74" width="132" height="20" fill="${headerBg}"/>
       <line x1="0" y1="74" x2="132" y2="74" stroke="${ink}" stroke-width="1" opacity="0.22"/>
       <text x="8" y="87" font-family="monospace" font-size="8.5" font-weight="700" fill="${ink}">${s.shortLabel}</text>
       <text x="124" y="87" text-anchor="end" font-family="monospace" font-size="8" font-weight="700" fill="${ink}" opacity="0.65">${s.estValue}</text>`
    : `<text x="8" y="86" font-family="monospace" font-size="7.5" font-weight="700" fill="${ink}" opacity="0.45">${s.shortLabel}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="132" height="94" viewBox="0 0 132 94">
    <rect width="132" height="94" fill="${bg}"/>
    <rect x="6" y="6" width="34" height="12" rx="3" fill="${headerBg}"/>
    <text x="23" y="14.5" text-anchor="middle" font-family="monospace" font-size="7.5" font-weight="700" fill="${ink}" opacity="0.72">FREE</text>
    ${badge}
    ${shapes[s.kind] ?? shapes.table}
    ${footer}
  </svg>`;

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/* ---------- runtime entities ---------- */

interface Item {
  el: HTMLDivElement;
  spec: Spec;
  x: number;
  grabbed: boolean;
  dir?: number;
  landedAt?: number;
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

const STATUS_ICONS_SVG = `
  <svg width="14" height="9" viewBox="0 0 14 9" fill="none" aria-hidden="true">
    <rect x="0" y="5.5" width="2.5" height="3.5" rx="0.7" fill="#fff"/>
    <rect x="3.5" y="3.8" width="2.5" height="5.2" rx="0.7" fill="#fff"/>
    <rect x="7" y="2" width="2.5" height="7" rx="0.7" fill="#fff"/>
    <rect x="10.5" y="0" width="2.5" height="9" rx="0.7" fill="#fff"/>
  </svg>
  <svg width="11" height="9" viewBox="0 0 12 9" fill="none" aria-hidden="true">
    <path d="M1 3.2C3.8 0.8 8.2 0.8 11 3.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M3 5.5C4.7 4 7.3 4 9 5.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="6" cy="7.8" r="1.1" fill="#fff"/>
  </svg>
  <svg width="18" height="9" viewBox="0 0 18 9" fill="none" aria-hidden="true">
    <rect x="0.75" y="0.75" width="14" height="7.5" rx="2" stroke="#fff" stroke-opacity="0.55" stroke-width="1.2"/>
    <rect x="2.2" y="2.2" width="11" height="4.6" rx="1" fill="#fff"/>
    <rect x="15.6" y="2.8" width="1.6" height="3.4" rx="0.7" fill="#fff" fill-opacity="0.6"/>
  </svg>`;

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

    /* ----- gantry rail ----- */
    const gantry = document.createElement("div");
    gantry.className = "m2-gantry";
    machine.appendChild(gantry);

    /* ----- belts ----- */
    const rollers: { el: HTMLDivElement; r: number; speed: number }[] = [];
    const beltConfs = [
      { cls: "m2-bt", h: 16, speed: TOP_SPEED, ends: [] as number[] },
      { cls: "m2-bb1", h: 18, speed: BOT_SPEED, ends: [1] as number[] },
      { cls: "m2-bb2", h: 18, speed: -BOT_SPEED, ends: [0] as number[] },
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
    rac.style.width = `${RACCOON_W}px`;
    rac.innerHTML = `<img src="/mascot/raccoon-dangle-640.webp" alt="Raccoon reaching up with both paws to inspect free listings" draggable="false" />`;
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
    machine.appendChild(counter);
    const scanEl = counter.querySelector<HTMLSpanElement>(".m2-scan")!;
    const gemEl = counter.querySelector<HTMLSpanElement>(".m2-gems")!;

    /* ----- central phone (authentic Hoardr keeper card) ----- */
    const phone = document.createElement("div");
    phone.className = "m2-phone";
    phone.innerHTML = `
      <div class="m2-phone-screen">
        <div class="m2-phone-island"></div>
        <div class="m2-phone-status">
          <span>9:41</span>
          <span class="m2-ps-icons">${STATUS_ICONS_SVG}</span>
        </div>
        <div class="m2-phone-header">
          <span class="m2-phone-brand">hoardr</span>
          <span class="m2-phone-ratio"><i></i><span class="m2-pr-text">3 / 94</span></span>
        </div>
        <div class="m2-keeper-card" role="button" tabindex="0" aria-label="View keeper receipt">
          <div class="m2-kc-thumb">
            <span class="m2-kc-free">FREE</span>
            <span class="m2-kc-score">95/100</span>
          </div>
          <div class="m2-kc-title"></div>
          <div class="m2-kc-meta"><i></i><span class="m2-kc-meta-text"></span></div>
          <div class="m2-kc-verdict"></div>
          <div class="m2-kc-actions">
            <button type="button" class="m2-kc-btn m2-kc-btn-claim">Claim it</button>
            <button type="button" class="m2-kc-btn m2-kc-btn-pass">Pass</button>
          </div>
        </div>
        <div class="m2-earlier">
          <div class="m2-earlier-label">earlier today</div>
          <div class="m2-earlier-list"></div>
        </div>
      </div>`;
    machine.appendChild(phone);

    const prText = phone.querySelector<HTMLSpanElement>(".m2-pr-text")!;
    const keeperCardEl = phone.querySelector<HTMLDivElement>(".m2-keeper-card")!;
    const kcThumb = phone.querySelector<HTMLDivElement>(".m2-kc-thumb")!;
    const kcScore = phone.querySelector<HTMLSpanElement>(".m2-kc-score")!;
    const kcTitle = phone.querySelector<HTMLDivElement>(".m2-kc-title")!;
    const kcMeta = phone.querySelector<HTMLSpanElement>(".m2-kc-meta-text")!;
    const kcVerdict = phone.querySelector<HTMLDivElement>(".m2-kc-verdict")!;
    const earlierList = phone.querySelector<HTMLDivElement>(".m2-earlier-list")!;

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
    const drawSpec = (): Spec => {
      if (Math.random() < 0.1) return drawNextGem();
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
    let paused = false;

    let activeSpec: Spec = GEMS[1];
    const earlierSpecs: Spec[] = [GEMS[0], GEMS[2]];

    const renderPhone = (justVerified: boolean) => {
      prText.textContent = `${gems} / ${scanned}`;
      kcThumb.style.backgroundImage = artURI(activeSpec, true);
      kcScore.textContent = `${activeSpec.score}/100`;
      kcTitle.textContent = activeSpec.title;
      kcMeta.textContent = `${activeSpec.distance} · ${justVerified ? "verified just now" : "verified 40s ago"}`;
      kcVerdict.textContent = activeSpec.verdict;
      earlierList.innerHTML = earlierSpecs
        .slice(0, 2)
        .map(
          (g) =>
            `<div class="m2-pk-row"><span class="m2-pk-title">${g.title}</span><span class="m2-pk-score">${g.score}</span></div>`
        )
        .join("");
    };

    const syncCounters = () => {
      scanEl.textContent = String(scanned).padStart(3, "0");
      gemEl.textContent = String(gems).padStart(2, "0");
      prText.textContent = `${gems} / ${scanned}`;
    };

    syncCounters();
    renderPhone(false);

    /* ----- thermal receipt popover ----- */
    let receiptEl: HTMLDivElement | null = null;
    const dismissReceipt = () => {
      if (!receiptEl) return;
      receiptEl.remove();
      receiptEl = null;
      paused = false;
    };
    const openReceiptFor = (s: Spec, anchorX: number, anchorY: number) => {
      dismissReceipt();
      paused = true;
      receiptEl = document.createElement("div");
      receiptEl.className = "m2-receipt";
      receiptEl.innerHTML = `
        <div class="m2-r-head">KEEPER RECEIPT</div>
        <div class="m2-r-row"><span>item</span><b>${s.title}</b></div>
        <div class="m2-r-row"><span>est. value</span><b>${s.estValue} (free)</b></div>
        <div class="m2-r-row"><span>distance</span><b>${s.distance}</b></div>
        <div class="m2-r-row"><span>score</span><b>${s.score}/100</b></div>
        <div class="m2-r-row"><span>freshness</span><b>verified live</b></div>
        <div class="m2-r-row"><span>verdict</span><b>${s.verdict}</b></div>
        <div class="m2-r-foot">every verdict is auditable — esc or click to dismiss</div>`;
      receiptEl.style.left = `${Math.max(16, Math.min(W - 260, anchorX))}px`;
      receiptEl.style.top = `${Math.max(24, Math.min(H - 210, anchorY))}px`;
      receiptEl.addEventListener("click", dismissReceipt);
      receiptEl.tabIndex = -1;
      receiptEl.setAttribute("role", "dialog");
      receiptEl.setAttribute("aria-label", "Keeper receipt");
      machine.appendChild(receiptEl);
      receiptEl.focus({ preventScroll: true });
    };
    const onReceiptKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && receiptEl) {
        ev.preventDefault();
        dismissReceipt();
        keeperCardEl.focus();
      }
    };
    document.addEventListener("keydown", onReceiptKey);

    keeperCardEl.addEventListener("click", () => openReceiptFor(activeSpec, 738, 224));
    keeperCardEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        openReceiptFor(activeSpec, 738, 224);
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissReceipt();
    };
    window.addEventListener("keydown", onKey);

    /* ----- card factory ----- */
    const makeCard = (s: Spec, judgedGem: boolean, interactive: boolean): HTMLDivElement => {
      const el = document.createElement("div");
      el.className = judgedGem ? "m2-card m2-gem" : "m2-card";
      el.style.backgroundImage = artURI(s, judgedGem);
      if (interactive) {
        el.style.pointerEvents = "auto";
        el.style.cursor = judgedGem ? "pointer" : "default";
        el.tabIndex = judgedGem ? 0 : -1;
        if (judgedGem) {
          el.setAttribute("role", "button");
          el.setAttribute("aria-label", `keeper: ${s.title}, score ${s.score}`);
        }
        const cap = () =>
          showCaption(
            judgedGem
              ? `${s.title} (${s.estValue}) — ${s.verdict} · click for receipt`
              : `${s.title} — ${s.verdict}`
          );
        el.addEventListener("mouseenter", cap);
        el.addEventListener("focus", cap);
        if (judgedGem) {
          const open = () => {
            const r = el.getBoundingClientRect();
            const mr = machine.getBoundingClientRect();
            const scale = mr.width / W;
            openReceiptFor(s, (r.left - mr.left) / scale - 40, (r.top - mr.top) / scale - 180);
          };
          el.addEventListener("click", open);
          el.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              open();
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
    held.style.backgroundImage = artURI(JUNK[1], false);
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
      rootStyle.setProperty("--crane-wire-h", `${Math.max(0, machineTop - 6)}px`);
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
      wire.style.height = `${Math.max(0, raccoon.len + 4)}px`;
      rac.style.transform = `translate3d(${-RACCOON_W / 2}px, ${raccoon.len}px, 0) rotate(${raccoon.bodyRot + raccoon.recoil}deg)`;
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

    /* ----- choreographed opening frame ----- */
    const seedXs = [54, 146, 238, 330, 422, 514, 606, 698, 790, 882, 974, 1066, 1158];
    for (const sx of seedXs) {
      const sp = JUNK[Math.floor(Math.random() * JUNK.length)];
      const el = makeCard(sp, false, true);
      el.style.transformOrigin = "50% 100%";
      machine.appendChild(el);
      itemsTop.push({ el, spec: sp, x: sx, grabbed: false });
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
    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.05) dt = 0.05;
      if (paused) return;
      time += dt;

      /* Spawn continuous stream on top belt */
      const newestX = itemsTop.length ? Math.min(...itemsTop.map((i) => i.x)) : 9999;
      if (newestX > 4) {
        const s = drawSpec();
        const el = makeCard(s, false, true);
        el.style.transformOrigin = "50% 100%";
        machine.appendChild(el);
        itemsTop.push({
          el,
          spec: s,
          x: -CARD_W * TOP_SCALE - 6 + (Math.random() * 6 - 3),
          grabbed: false,
        });
      }

      /* Move top belt items */
      for (let i = itemsTop.length - 1; i >= 0; i--) {
        const it = itemsTop[i];
        if (it.grabbed) continue;
        it.x += TOP_SPEED * dt;
        const ty = TOP_BELT_Y - CARD_H;
        it.el.style.transform = `translate3d(${it.x - CARD_W / 2}px, ${ty}px, 0) scale(${TOP_SCALE})`;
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
        const arrived = dir > 0 ? it.x >= 452 : it.x <= 748;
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
          if (activeSpec.id !== a.spec.id) {
            const prevIdx = earlierSpecs.findIndex((g) => g.id === activeSpec.id);
            if (prevIdx >= 0) earlierSpecs.splice(prevIdx, 1);
            earlierSpecs.unshift(activeSpec);
            const dupActive = earlierSpecs.findIndex((g) => g.id === a.spec.id);
            if (dupActive >= 0) earlierSpecs.splice(dupActive, 1);
            if (earlierSpecs.length > 3) earlierSpecs.pop();
            activeSpec = a.spec;
          }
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
            held.style.backgroundImage = artURI(heldSpec, false);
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
              held.style.backgroundImage = artURI(heldSpec, true);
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
            falling.push({
              el,
              spec: heldSpec,
              x: raccoon.x,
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
    };

    setRigTransform();
    raf = requestAnimationFrame(tick);

    return () => {
      document.removeEventListener("keydown", onReceiptKey);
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
          backgroundImage: artURI(sp, judgedGem),
          transform: `translate3d(${x - CARD_W / 2}px, ${y}px, 0) scale(${scale})`,
          transformOrigin: "50% 100%",
          ...extra,
        }}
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
          <div className="m2-gantry" />
          <div className="m2-belt m2-bt"><div className="m2-belt-tread" /></div>
          <div className="m2-belt m2-bb1"><div className="m2-belt-tread" /></div>
          <div className="m2-belt m2-bb2"><div className="m2-belt-tread" /></div>

          <div className="m2-rig-clip">
            <div className="m2-rig" style={{ transform: "translate3d(560px, 0, 0)" }}>
              <div className="m2-pendulum">
                <div className="m2-wire" style={{ height: 18 }} />
                <div
                  className="m2-raccoon"
                  style={{ width: RACCOON_W, transform: `translate3d(${-RACCOON_W / 2}px, 12px, 0)` }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/mascot/raccoon-dangle-640.webp" alt="Raccoon reaching up with both paws to inspect free listings" />
                </div>
              </div>
            </div>
          </div>

          {[54, 146, 238, 330, 422, 698, 790, 882, 974, 1066].map((x, i) =>
            staticCard(JUNK[i % JUNK.length], x, beltTy, TOP_SCALE, false)
          )}
          {staticCard(GEMS[3], 900, 260, 0.92, true, { transformOrigin: "50% 50%", zIndex: 22 })}
          {staticCard(GEMS[4], 295, botTy, BOT_SCALE, true, { zIndex: 22 })}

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

          <div className="m2-phone">
            <div className="m2-phone-screen">
              <div className="m2-phone-island" />
              <div className="m2-phone-status"><span>9:41</span></div>
              <div className="m2-phone-header">
                <span className="m2-phone-brand">hoardr</span>
                <span className="m2-phone-ratio"><i /><span>3 / 94</span></span>
              </div>
              <div className="m2-keeper-card">
                <div className="m2-kc-thumb" style={{ backgroundImage: artURI(GEMS[1], true) }}>
                  <span className="m2-kc-free">FREE</span>
                  <span className="m2-kc-score">95/100</span>
                </div>
                <div className="m2-kc-title">{GEMS[1].title}</div>
                <div className="m2-kc-meta"><i /><span>{GEMS[1].distance} · verified 40s ago</span></div>
                <div className="m2-kc-verdict">{GEMS[1].verdict}</div>
                <div className="m2-kc-actions">
                  <span className="m2-kc-btn m2-kc-btn-claim" style={{ textAlign: "center" }}>Claim it</span>
                  <span className="m2-kc-btn m2-kc-btn-pass">Pass</span>
                </div>
              </div>
              <div className="m2-earlier">
                <div className="m2-earlier-label">earlier today</div>
                <div className="m2-pk-row">
                  <span className="m2-pk-title">{GEMS[0].title}</span>
                  <span className="m2-pk-score">{GEMS[0].score}</span>
                </div>
                <div className="m2-pk-row">
                  <span className="m2-pk-title">{GEMS[2].title}</span>
                  <span className="m2-pk-score">{GEMS[2].score}</span>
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
