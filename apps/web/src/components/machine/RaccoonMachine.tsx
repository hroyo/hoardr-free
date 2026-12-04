"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./machine.css";

/* ========================================================================
   RaccoonMachine v3 — the thrift line

   Top belt: EVERYTHING flows past left→right, dense and fast, mostly junk.
   Junk just exits the frame untouched. The raccoon watches from its wire,
   plucks candidates, scans them, flings junk spinning offscreen, and drops
   gems through the scan beam onto the bottom belt — sparse, slow, dignified —
   where they ride into the phone.

   Internal coordinate system: 1200 x 620 units.
   ======================================================================== */

const W = 1200;
const H = 620;
const CARD_W = 132;
const CARD_H = 94;
const RACCOON_W = 128;

const TOP_BELT_Y = 140; // surface line of the back belt
const TOP_SPEED = 95; // u/s — comically busy
const TOP_SCALE = 0.62; // back-layer cards are smaller + dimmer
const BOT_BELT_Y = 585;
const BOT_SPEED = 22;
const BOT_SCALE = 1.28; // foreground cards are big
const LASER_Y = 370;

const HOVER_LEN = 28; // wire length while patrolling
const GRAB_LEN = 77; // wire length with paws on the card

const GRAVITY = 1500; // u/s^2

/* ---------- listing content ---------- */

interface Spec {
  id: number;
  title: string;
  kind: string;
  verdict: string;
  score: number;
  gem: boolean;
}

let specId = 0;
function spec(title: string, kind: string, verdict: string, score: number, gem: boolean): Spec {
  return { id: specId++, title, kind, verdict, score, gem };
}

const JUNK: Spec[] = [
  spec("couch — must go TODAY", "couch", "smells like regret and cat", 12, false),
  spec("free dirt", "lamp", "it is, in fact, dirt", 2, false),
  spec("partially working microwave", "monitor", "the wrong kind of partially", 18, false),
  spec("one rollerblade (left)", "chair", "there is one (1) rollerblade", 8, false),
  spec("mystery cables, box of", "monitor", "usb 1.0. all of them.", 22, false),
  spec("bean bag chair, suspicious", "chair", "the suspicion is warranted", 15, false),
  spec("broken treadmill — great project", "table", "the project is a treadmill", 11, false),
  spec("VHS tapes, 200+, no rewinder", "monitor", "unrewound. all of them.", 6, false),
  spec("fish tank, slight leak", "table", "'slight'", 9, false),
  spec("tv stand for tv i no longer have", "table", "solving a problem nobody has", 14, false),
  spec("cordless phone (corded)", "monitor", "a lie in listing form", 5, false),
  spec("exercise bike, clothes rack era", "bike", "already performing its final function", 16, false),
  spec("rug, needs love (and cleaning)", "chair", "love cannot fix this", 10, false),
  spec("king mattress, minor stains", "couch", "the stains are not minor", 3, false),
  spec("printer, works sometimes", "monitor", "'sometimes' load-bearing", 13, false),
  spec("lava lamp, no lava", "lamp", "just lamp", 7, false),
  spec("ski boot, single", "chair", "the mountain keeps the other", 4, false),
  spec("CRT monitor, 40 lbs of glass", "monitor", "a hernia with a screen", 8, false),
  spec("futon frame, some assembly required", "couch", "disassembly also required", 12, false),
  spec("ping pong table, one leg short", "table", "playing uphill since 2019", 10, false),
];

const GEMS: Spec[] = [
  spec("teak desk lamp, minor scratch", "lamp", "worth the drive across town. probably two towns.", 91, true),
  spec("herman miller aeron, needs love", "chair", "a $1,200 chair someone is tired of looking at", 95, true),
  spec("leica m3, sticky shutter", "monitor", "a $40 fix on a $900 body", 93, true),
  spec("acoustic guitar, one string shy", "guitar", "strings cost $8. the guitar does not.", 89, true),
  spec("cast iron set, surface rust", "table", "one reseasoning away from heirloom", 90, true),
  spec("mechanical keyboard, needs a clean", "monitor", "crumbs are free too, technically", 87, true),
];

function drawSpec(): Spec {
  if (Math.random() < 0.24) return GEMS[Math.floor(Math.random() * GEMS.length)];
  return JUNK[Math.floor(Math.random() * JUNK.length)];
}

/* ---------- procedural image-only card art ---------- */

function artURI(s: Spec): string {
  const junkPalettes = [
    ["#6b5d4f", "#4a4038"],
    ["#5a5348", "#3f3a32"],
    ["#63564a", "#453d33"],
    ["#585043", "#3e382f"],
  ];
  const gemPalettes = [
    ["#a5682a", "#54381c"],
    ["#4a6741", "#2a3d26"],
    ["#4a4a4a", "#242424"],
    ["#6e4620", "#3e2410"],
  ];
  const pal = s.gem ? gemPalettes[s.id % 4] : junkPalettes[s.id % 4];
  const light = s.gem ? "#ffe9c9" : "#cfc4b4";
  const shapes: Record<string, string> = {
    couch: `<rect x="6" y="30" width="84" height="28" rx="7" fill="${pal[0]}"/><rect x="12" y="18" width="72" height="20" rx="7" fill="${pal[0]}"/><rect x="10" y="54" width="8" height="8" fill="#2a241e"/><rect x="78" y="54" width="8" height="8" fill="#2a241e"/>`,
    chair: `<rect x="34" y="8" width="10" height="30" fill="${pal[0]}"/><rect x="54" y="8" width="10" height="30" fill="${pal[0]}"/><rect x="28" y="34" width="42" height="9" rx="2" fill="${pal[0]}"/><rect x="31" y="43" width="6" height="20" fill="#2a241e"/><rect x="61" y="43" width="6" height="20" fill="#2a241e"/>`,
    lamp: `<polygon points="40,26 58,26 66,8 32,8" fill="${pal[0]}"/><rect x="47" y="26" width="4" height="28" fill="#2a241e"/><ellipse cx="49" cy="56" rx="15" ry="5" fill="${pal[0]}"/>`,
    monitor: `<rect x="20" y="10" width="56" height="36" rx="3" fill="${pal[0]}"/><rect x="24" y="14" width="48" height="28" fill="${pal[1]}"/><rect x="44" y="46" width="8" height="10" fill="#2a241e"/><rect x="34" y="56" width="28" height="4" fill="#2a241e"/>`,
    guitar: `<ellipse cx="36" cy="44" rx="19" ry="15" fill="${pal[0]}"/><circle cx="36" cy="44" r="6" fill="${pal[1]}"/><rect x="50" y="38" width="42" height="7" fill="#2a241e"/><rect x="88" y="35" width="8" height="13" rx="2" fill="${pal[0]}"/>`,
    bike: `<circle cx="28" cy="46" r="15" fill="none" stroke="${pal[0]}" stroke-width="5"/><circle cx="72" cy="46" r="15" fill="none" stroke="${pal[0]}" stroke-width="5"/><path d="M28 46 L46 24 L72 46 M46 24 L60 24" stroke="#2a241e" stroke-width="4" fill="none"/>`,
    table: `<rect x="10" y="26" width="76" height="7" rx="2" fill="${pal[0]}"/><rect x="16" y="33" width="6" height="28" fill="#2a241e"/><rect x="74" y="33" width="6" height="28" fill="#2a241e"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="68"><rect width="96" height="68" fill="${pal[1]}"/><circle cx="78" cy="14" r="16" fill="rgba(255,255,255,0.07)"/>${shapes[s.kind] ?? shapes.table}<rect x="4" y="4" width="16" height="16" fill="${light}" opacity="0.12"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/* ---------- runtime entities ---------- */

interface Item {
  el: HTMLDivElement;
  spec: Spec;
  x: number; // center x
  grabbed: boolean;
  dir?: number; // bottom belt travel direction: +1 rightward, -1 leftward
  landedAt?: number; // time of belt impact — drives the one-shot settle squash
}

interface Falling {
  el: HTMLDivElement;
  spec: Spec;
  x: number;
  y: number; // center y
  y0: number;
  vy: number;
  rot: number;
  crossedLaser: boolean;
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
  | { name: "fling"; item: Item }
  | { name: "release"; item: Item; until: number }
  | { name: "retract"; until: number };

export default function RaccoonMachine() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const machineRef = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const frame = requestAnimationFrame(() => setReduced(mq.matches));
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", on);
    return () => {
      cancelAnimationFrame(frame);
      mq.removeEventListener("change", on);
    };
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    const machine = machineRef.current;
    if (!wrap || !machine || reduced) return;

    machine.innerHTML = "";
    machine.style.pointerEvents = "auto";

    /* ----- scale ----- */
    const resize = () => {
      machine.style.transform = `scale(${wrap.clientWidth / W})`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    /* ----- static DOM ----- */
    const rail = document.createElement("div");
    rail.className = "rail";
    machine.appendChild(rail);

    const rollers: { el: HTMLDivElement; r: number; speed: number }[] = [];
    // rollers only at visible belt terminations — belts running offscreen get none
    const beltConfs = [
      { cls: "bt", h: 8, speed: 95, ends: [] as number[] },
      { cls: "bb1", h: 13, speed: 22, ends: [1] as number[] }, // terminates at the phone
      { cls: "bb2", h: 13, speed: -22, ends: [0] as number[] }, // terminates at the phone
    ];
    for (const conf of beltConfs) {
      const zone = document.createElement("div");
      zone.className = `belt-zone ${conf.cls}`;
      zone.appendChild(document.createElement("div")).className = "belt-dots";
      machine.appendChild(zone);
      for (const side of conf.ends) {
        const d = conf.h - 6; // contained inside the belt body
        const roll = document.createElement("div");
        roll.className = "roller";
        roll.style.boxSizing = "border-box";
        roll.style.width = `${d}px`;
        roll.style.height = `${d}px`;
        roll.style.left = side === 0 ? "2px" : "";
        roll.style.right = side === 1 ? "2px" : "";
        roll.style.marginTop = `${-d / 2}px`;
        zone.appendChild(roll);
        rollers.push({ el: roll, r: d / 2, speed: conf.speed });
      }
    }
    const beltTop = machine.querySelector<HTMLDivElement>(".belt-zone.bt")!;
    const beltBotL = machine.querySelector<HTMLDivElement>(".belt-zone.bb1")!;
    const beltBotR = machine.querySelector<HTMLDivElement>(".belt-zone.bb2")!;



    /* ----- raccoon rig — lives in a page-level overlay so the crane
       hangs from the top of the window, above the UI ----- */
    const overlay = document.createElement("div");
    overlay.style.position = "absolute";
    overlay.style.inset = "0 auto auto 0";
    overlay.style.width = "0";
    overlay.style.height = "0";
    overlay.style.overflow = "visible";
    overlay.style.pointerEvents = "none";
    overlay.style.zIndex = "80";
    document.body.appendChild(overlay);
    const rig = document.createElement("div");
    rig.className = "rig";
    rig.style.position = "absolute";
    const scaler = document.createElement("div");
    scaler.style.position = "absolute";
    scaler.style.transformOrigin = "top left";
    const pendulum = document.createElement("div");
    pendulum.className = "pendulum";
    const car = document.createElement("div");
    car.className = "rig-car";
    const wireHero = document.createElement("div");
    wireHero.className = "wire-hero";
    const wire = document.createElement("div");
    wire.className = "wire";
    const rac = document.createElement("div");
    rac.className = "raccoon";
    rac.style.width = `${RACCOON_W}px`;
    rac.innerHTML = `<img src="/mascot/raccoon-dangle-640.webp" alt="" draggable="false" />`;
    pendulum.appendChild(wireHero);
    pendulum.appendChild(wire);
    pendulum.appendChild(rac);
    scaler.appendChild(car);
    scaler.appendChild(pendulum);
    rig.appendChild(scaler);
    overlay.appendChild(rig);

    /* ----- counters ----- */
    const hc = document.createElement("div");
    hc.className = "hit-counter";
    hc.innerHTML = `<div class="hc-label">scanned</div><div class="hc-scan">000</div><div class="hc-label">worth your time</div><div class="hc-gems">00</div>`;
    machine.appendChild(hc);
    const scanEl = hc.querySelector<HTMLDivElement>(".hc-scan")!;
    const gemEl = hc.querySelector<HTMLDivElement>(".hc-gems")!;

    /* ----- phone ----- */
    const phone = document.createElement("div");
    phone.className = "phone";
    phone.innerHTML = `
      <div class="phone-screen">
        <div class="phone-island"></div>
        <div class="phone-status">
          <span>9:41</span>
          <span class="ps-icons">
            <i style="width:12px;height:8px"></i>
            <i style="width:10px;height:8px"></i>
            <i style="width:16px;height:8px;border-radius:2px"></i>
          </span>
        </div>
        <div class="phone-body">
          <div class="phone-tag">hoardr</div>
          <div class="phone-count">00</div>
          <div class="phone-count-label">worth your time</div>
          <div class="phone-scanned">of 000 scanned</div>
          <div class="phone-alert">
            <div class="pa-title">—</div>
            <div class="pa-verdict">the belt is empty. for now.</div>
            <div class="pa-score"></div>
          </div>
          <div class="phone-keepers"></div>
        </div>
      </div>`;
    machine.appendChild(phone);
    const phoneCount = phone.querySelector<HTMLDivElement>(".phone-count")!;
    const phoneScanned = phone.querySelector<HTMLDivElement>(".phone-scanned")!;
    const paTitle = phone.querySelector<HTMLDivElement>(".pa-title")!;
    const paVerdict = phone.querySelector<HTMLDivElement>(".pa-verdict")!;
    const paScore = phone.querySelector<HTMLDivElement>(".pa-score")!;
    const pkList = phone.querySelector<HTMLDivElement>(".phone-keepers")!;
    const keeperRows: string[] = [];

    /* ----- caption ----- */
    const caption = document.createElement("div");
    caption.className = "caption";
    machine.appendChild(caption);
    let captionTimer = 0;

    /* ----- state ----- */
    const itemsTop: Item[] = [];
    const itemsBot: Item[] = [];
    const falling: Falling[] = [];
    const particles: Particle[] = [];
    const absorbing: Absorbing[] = [];
    let scanned = 87;
    let gems = 2;
    let paused = false;
    scanEl.textContent = String(scanned).padStart(3, "0");
    gemEl.textContent = String(gems).padStart(2, "0");
    phoneCount.textContent = String(gems).padStart(2, "0");
    phoneScanned.textContent = `of ${String(scanned).padStart(3, "0")} scanned`;
    paTitle.textContent = GEMS[1].title;
    paVerdict.textContent = GEMS[1].verdict;
    paScore.textContent = `score ${GEMS[1].score}/100 · judged 8s ago`;

    let receiptEl: HTMLDivElement | null = null;
    const dismissReceipt = () => {
      if (!receiptEl) return;
      receiptEl.remove();
      receiptEl = null;
      paused = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissReceipt();
    };
    window.addEventListener("keydown", onKey);

    const showCaption = (text: string) => {
      caption.textContent = text;
      caption.style.opacity = "1";
      window.clearTimeout(captionTimer);
      captionTimer = window.setTimeout(() => {
        caption.style.opacity = "0";
      }, 2200);
    };

    /* ----- item factory ----- */
    const makeCard = (s: Spec, interactive: boolean): HTMLDivElement => {
      const el = document.createElement("div");
      el.className = "card";
      el.style.backgroundImage = artURI(s);
      if (interactive) {
        el.style.pointerEvents = "auto";
        el.style.cursor = s.gem ? "pointer" : "default";
        el.tabIndex = 0;
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", s.gem ? `keeper: ${s.title}` : `listing: ${s.title}`);
        const cap = () => showCaption(`${s.title}${s.gem ? ` — ${s.verdict}` : ""}`);
        el.addEventListener("mouseenter", cap);
        el.addEventListener("focus", cap);
        const openReceipt = () => {
          if (!s.gem) return;
          paused = true;
          dismissReceipt();
          receiptEl = document.createElement("div");
          receiptEl.className = "receipt";
          receiptEl.innerHTML = `
            <div class="r-head">KEEPER RECEIPT</div>
            <div class="r-row"><span>item</span><b>${s.title}</b></div>
            <div class="r-row"><span>score</span><b>${s.score}/100</b></div>
            <div class="r-row"><span>scanned before it</span><b>${scanned}</b></div>
            <div class="r-row"><span>verdict</span><b>${s.verdict}</b></div>
            <div class="r-foot">every verdict is auditable — tap to dismiss</div>`;
          const r = el.getBoundingClientRect();
          const mr = machine.getBoundingClientRect();
          const scale = mr.width / W;
          receiptEl.style.left = `${Math.max(10, Math.min(W - 250, (r.left - mr.left) / scale - 100))}px`;
          receiptEl.style.top = `${(r.top - mr.top) / scale - 150}px`;
          receiptEl.addEventListener("click", dismissReceipt);
          machine.appendChild(receiptEl);
        };
        el.addEventListener("click", openReceipt);
        el.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            openReceipt();
          }
        });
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

    const setRigTransform = () => {
      const rect = machine.getBoundingClientRect();
      const scale = rect.width / W;
      const pageX = rect.left + window.scrollX + raccoon.x * scale;
      const pageY = rect.top + window.scrollY;
      rig.style.transform = `translate3d(${pageX}px, ${pageY}px, 0)`;
      scaler.style.transform = `scale(${scale})`;
      pendulum.style.transform = `rotate(${raccoon.sway}deg)`;
      const wireTop = -(rect.top + window.scrollY) / scale;
      wireHero.style.top = `${wireTop}px`;
      wireHero.style.height = `${Math.max(0, -wireTop)}px`;
      wire.style.top = "0px";
      wire.style.height = `${raccoon.len}px`;
      car.style.top = `${wireTop - 7}px`;
      car.style.position = "absolute";
      pendulum.style.transformOrigin = `0px ${wireTop}px`;
      rac.style.transform = `translate3d(${-RACCOON_W / 2}px, ${raccoon.len}px, 0) rotate(${raccoon.bodyRot + raccoon.recoil}deg)`;
    };

    /* ----- brain ----- */
    let phase: Phase;
    const held = makeCard(GEMS[0], false);
    held.style.display = "none";
    held.style.zIndex = "27";
    held.style.position = "absolute";
    scaler.appendChild(held);
    const scanline = document.createElement("div");
    scanline.className = "scanline";
    held.appendChild(scanline);
    let heldSpec: Spec | null = JUNK[1];
    held.style.backgroundImage = artURI(JUNK[1]);
    held.style.display = "block";
    held.classList.add("scanning");
    phase = { name: "inspect", item: { el: held, spec: JUNK[1], x: 560, grabbed: true }, until: 0.9 };
    {
      const airSpec = JUNK[8];
      const airEl = makeCard(airSpec, false);
      airEl.style.filter = "brightness(0.72) saturate(0.85)";
      machine.appendChild(airEl);
      particles.push({
        el: airEl, x: 700, y: 180, vx: 300, vy: -60, rot: 40, vr: 620,
        s0: TOP_SCALE, s1: 1.7, t: 0.35,
      });
    }

    const positionHeld = () => {
      // held lives inside the rig overlay — coordinates are relative to the raccoon, not the machine
      held.style.transform = `translate3d(${-CARD_W / 2}px, ${raccoon.len + 6}px, 0) rotate(${raccoon.sway}deg) scale(${TOP_SCALE})`;
    };

    const fling = (s: Spec) => {
      const el = makeCard(s, false);
      const dir = Math.random() < 0.5 ? -1 : 1;
      const toward = Math.random() < 0.5;
      const p: Particle = {
        el,
        x: raccoon.x,
        y: raccoon.len + 30,
        vx: dir * (240 + Math.random() * 260),
        vy: -(420 + Math.random() * 260),
        rot: 0,
        vr: dir * (540 + Math.random() * 720),
        s0: TOP_SCALE,
        s1: toward ? 1.7 : 0.25,
        t: 0,
      };
      el.style.filter = "brightness(0.72) saturate(0.85)";
      el.style.zIndex = Math.random() < 0.5 ? "15" : "29";
      machine.appendChild(el);
      particles.push(p);
    };

    const pickCandidate = (): Item | null => {
      const window_ = itemsTop.filter((i) => !i.grabbed && i.x > 240 && i.x < 880);
      if (!window_.length) return null;
      const gemsAvail = window_.filter((i) => i.spec.gem);
      if (gemsAvail.length && Math.random() < 0.65) {
        return gemsAvail[Math.floor(Math.random() * gemsAvail.length)];
      }
      return window_[Math.floor(Math.random() * window_.length)];
    };

    /* ----- choreographed opening frame -----
       First paint must already tell the story: junk flowing, the raccoon
       mid-inspection, one rejection in the air, one gem falling, one landed. */
    const seedXs = [60, 142, 224, 306, 388, 470, 552, 634, 716, 798, 880, 962, 1044];
    for (const sx of seedXs) {
      const sp = JUNK[Math.floor(Math.random() * JUNK.length)];
      const el = makeCard(sp, true);
      el.style.filter = "brightness(0.72) saturate(0.85)";
      el.style.transformOrigin = "50% 100%";
      machine.appendChild(el);
      itemsTop.push({ el, spec: sp, x: sx, grabbed: false });
    }
    {
      const g = GEMS[3];
      const el = makeCard(g, true);
      el.style.filter = "brightness(0.72) saturate(0.85)";
      el.style.zIndex = "17";
      machine.appendChild(el);
      const startCY = LASER_Y + 60;
      falling.push({ el, spec: g, x: 520, y: startCY, y0: startCY - 90, vy: 240, rot: -8, crossedLaser: true });
    }
    {
      const g = GEMS[0];
      const el = makeCard(g, true);
      el.classList.add("gem-card");
      machine.appendChild(el);
      itemsBot.push({ el, spec: g, x: 400, grabbed: false, dir: 1, landedAt: -1 });
    }

    /* ----- spawning ----- */

    /* ----- main loop ----- */
    let last = performance.now();
    let time = 0;
    let raf = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.05) dt = 0.05;
      if (paused) {
        return;
      }
      time += dt;

      /* spawn stream on top belt — purely position-driven:
         a new card enters the moment the previous one clears the edge,
         so the feed is continuous by construction */
      const newestX = itemsTop.length ? Math.min(...itemsTop.map((i) => i.x)) : 9999;
      if (newestX > 0) {
        const s = drawSpec();
        const el = makeCard(s, true);
        el.style.filter = "brightness(0.72) saturate(0.85)";
        el.style.transformOrigin = "50% 100%";
        machine.appendChild(el);
        itemsTop.push({ el, spec: s, x: -CARD_W * TOP_SCALE + 4 + (Math.random() * 6 - 3), grabbed: false });
      }

      /* move top belt items */
      for (let i = itemsTop.length - 1; i >= 0; i--) {
        const it = itemsTop[i];
        if (it.grabbed) continue;
        it.x += TOP_SPEED * dt;
        const ty = TOP_BELT_Y - 1 - CARD_H;
        it.el.style.transform = `translate3d(${it.x - CARD_W / 2}px, ${ty}px, 0) scale(${TOP_SCALE})`;
        if (it.x > W + CARD_W) {
          scanned++;
          scanEl.textContent = String(scanned).padStart(3, "0");
          phoneScanned.textContent = `of ${String(scanned).padStart(3, "0")} scanned`;
          it.el.remove();
          itemsTop.splice(i, 1);
        }
      }

      /* move bottom belt gems — two segments converging on the central phone */
      for (let i = itemsBot.length - 1; i >= 0; i--) {
        const it = itemsBot[i];
        const dir = it.dir ?? 1;
        it.x += BOT_SPEED * dt * dir;
        const ty = BOT_BELT_Y - 1 - CARD_H;
        let sqx = 1;
        let sqy = 1;
        if (it.landedAt !== undefined) {
          const ts = time - it.landedAt;
          if (ts < 0.55) {
            const osc = Math.cos(ts * Math.PI * 5.5) * Math.exp(-ts * 7);
            sqy = 1 - osc * 0.3;
            sqx = 1 + osc * 0.16;
          }
        }
        it.el.style.transformOrigin = "50% 100%";
        it.el.style.transform = `translate3d(${it.x - CARD_W / 2}px, ${ty}px, 0) scale(${BOT_SCALE * sqx}, ${BOT_SCALE * sqy})`;
        const arrived = dir > 0 ? it.x >= 456 : it.x <= 744;
        if (arrived) {
          absorbing.push({ el: it.el, spec: it.spec, x: it.x, t: 0, dir });
          itemsBot.splice(i, 1);
        }
      }

      /* absorbing into phone */
      for (let i = absorbing.length - 1; i >= 0; i--) {
        const a = absorbing[i];
        a.t += dt;
        const k = Math.min(1, a.t / 0.4);
        const ty = BOT_BELT_Y - 1 - CARD_H;
        a.el.style.transformOrigin = "50% 50%";
        a.el.style.transform = `translate3d(${a.x - CARD_W / 2 + a.dir * k * 60}px, ${ty - k * 60}px, 0) scale(${BOT_SCALE * (1 - k * 0.9)})`;
        a.el.style.opacity = String(1 - k);
        if (k >= 1) {
          a.el.remove();
          absorbing.splice(i, 1);
          paTitle.textContent = a.spec.title;
          paVerdict.textContent = a.spec.verdict;
          paScore.textContent = `score ${a.spec.score}/100 · judged 8s ago`;
          const dupe = keeperRows.findIndex((r) => r.includes(`<b>${a.spec.title}</b>`));
          if (dupe >= 0) keeperRows.splice(dupe, 1);
          keeperRows.unshift(`<div class="pk-row"><b>${a.spec.title}</b> · ${a.spec.score}/100</div>`);
          if (keeperRows.length > 2) keeperRows.pop();
          pkList.innerHTML = keeperRows.join("");
          phone.classList.remove("flash");
          void phone.offsetWidth;
          phone.classList.add("flash");
        }
      }

      /* falling gems */
      const landCY = BOT_BELT_Y - (CARD_H * BOT_SCALE) / 2 - 5;
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.vy += GRAVITY * dt;
        f.y += f.vy * dt;
        f.rot *= 1 - 2.4 * dt;
        if (!f.crossedLaser && f.y >= LASER_Y) {
          f.crossedLaser = true;
        }
        const prog = Math.max(0, Math.min(1, (f.y - f.y0) / Math.max(1, landCY - f.y0)));
        const sc = TOP_SCALE + (BOT_SCALE - TOP_SCALE) * prog;
        if (f.y >= landCY) {
          f.el.classList.add("gem-card");
          f.el.style.filter = "";
          f.el.style.zIndex = "21";
          itemsBot.push({ el: f.el, spec: f.spec, x: f.x, grabbed: false, dir: f.x < 600 ? 1 : -1, landedAt: time });
          falling.splice(i, 1);
          continue;
        }
        f.el.style.transformOrigin = "50% 50%";
        f.el.style.transform = `translate3d(${f.x - CARD_W / 2}px, ${f.y - CARD_H / 2}px, 0) rotate(${f.rot}deg) scale(${sc})`;
      }

      /* flung junk particles */
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.t += dt;
        p.vy += GRAVITY * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        const sc = p.s0 + (p.s1 - p.s0) * Math.min(1, p.t / 1.1);
        p.el.style.transformOrigin = "50% 50%";
        p.el.style.transform = `translate3d(${p.x - CARD_W / 2}px, ${p.y}px, 0) rotate(${p.rot}deg) scale(${sc})`;
        if (p.y > H + 120 || p.x < -160 || p.x > W + 160) {
          p.el.remove();
          particles.splice(i, 1);
        }
      }

      /* laser pulse decay */

      /* belt scroll */
      const dotsT = beltTop.querySelector<HTMLDivElement>(".belt-dots")!;
      const dotsBL = beltBotL.querySelector<HTMLDivElement>(".belt-dots")!;
      const dotsBR = beltBotR.querySelector<HTMLDivElement>(".belt-dots")!;
      dotsT.style.backgroundPosition = `${time * TOP_SPEED}px 50%`;
      dotsBL.style.backgroundPosition = `${time * BOT_SPEED}px 50%`;
      dotsBR.style.backgroundPosition = `${-time * BOT_SPEED}px 50%`;
      for (const roll of rollers) {
        roll.el.style.transform = `rotate(${(time * roll.speed / roll.r) * (180 / Math.PI)}deg)`;
      }

      /* ----- raccoon brain ----- */
      const targetLen = phase.name === "dive" ? GRAB_LEN : HOVER_LEN;
      raccoon.len += (targetLen - raccoon.len) * Math.min(1, dt * 7);

      let targetX = raccoon.x;
      let speed = 340;

      switch (phase.name) {
        case "patrol": {
          targetX = 560 + Math.sin(time * 0.6) * 140;
          speed = 140;
          if (time >= phase.until) {
            const cand = pickCandidate();
            if (cand) {
              cand.grabbed = true;
              phase = { name: "track", item: cand };
            } else {
              phase = { name: "patrol", until: time + 0.8 };
            }
          }
          break;
        }
        case "track": {
          targetX = phase.item.x;
          speed = 520;
          if (Math.abs(raccoon.x - targetX) < 14) {
            phase = { name: "dive", item: phase.item };
          }
          if (!itemsTop.includes(phase.item)) {
            phase = { name: "patrol", until: time + 0.6 };
          }
          break;
        }
        case "dive": {
          targetX = phase.item.x;
          speed = 460;
          if (Math.abs(raccoon.len - GRAB_LEN) < 4) {
            const idx = itemsTop.indexOf(phase.item);
            if (idx >= 0) {
              itemsTop.splice(idx, 1);
              phase.item.el.remove();
            }
            heldSpec = phase.item.spec;
            held.style.backgroundImage = artURI(heldSpec);
            held.style.display = "block";
            phase = { name: "hoist", item: phase.item, until: time + 0.4 };
          }
          break;
        }
        case "hoist": {
          if (time >= phase.until) {
            held.classList.add("scanning");
            phase = { name: "inspect", item: phase.item, until: time + 0.55 };
          }
          break;
        }
        case "inspect": {
          if (time >= phase.until) {
            held.classList.remove("scanning");
            scanned++;
            scanEl.textContent = String(scanned).padStart(3, "0");
            phoneScanned.textContent = `of ${String(scanned).padStart(3, "0")} scanned`;
            if (heldSpec?.gem) {
              phase = { name: "release", item: phase.item, until: time + 0.3 };
            } else {
              phase = { name: "fling", item: phase.item };
            }
          }
          break;
        }
        case "fling": {
          raccoon.recoil = heldSpec && raccoon.vx >= 0 ? -9 : 9;
          if (heldSpec) fling(heldSpec);
          held.style.display = "none";
          heldSpec = null;
          phase = { name: "retract", until: time + 1.4 + Math.random() * 1.2 };
          break;
        }
        case "release": {
          if (time >= phase.until && heldSpec) {
            const el = makeCard(heldSpec, true);
            machine.appendChild(el);
            el.style.filter = "brightness(0.72) saturate(0.85)";
            const startCY = raccoon.len + 30;
            const dropX = raccoon.x < 600
              ? Math.max(110, Math.min(370, raccoon.x))
              : Math.max(830, Math.min(1090, raccoon.x));
            falling.push({
              el,
              spec: heldSpec,
              x: dropX,
              y: startCY,
              y0: startCY,
              vy: 0,
              rot: raccoon.sway,
              crossedLaser: false,
            });
            el.style.zIndex = "17";
            held.style.display = "none";
            heldSpec = null;
            /* the verdict is the moment of approval — count it now,
               not when the phone digests it */
            gems++;
            gemEl.textContent = String(gems).padStart(2, "0");
            phoneCount.textContent = String(gems).padStart(2, "0");
            phase = { name: "retract", until: time + 2.2 + Math.random() * 1.4 };
          }
          break;
        }
        case "retract": {
          targetX = 560;
          speed = 260;
          if (time >= phase.until) {
            phase = { name: "patrol", until: time + 0.3 };
          }
          break;
        }
      }

      const dx = targetX - raccoon.x;
      const step = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
      raccoon.x += step;
      raccoon.vx = step / Math.max(dt, 0.001);

      /* pendulum sway from motion */
      const targetSway = Math.max(-4, Math.min(4, -raccoon.vx * 0.008));
      raccoon.swayV += (targetSway - raccoon.sway) * dt * 8;
      raccoon.swayV *= 1 - 3.5 * dt;
      raccoon.sway += raccoon.swayV * dt * 8;

      /* body pose: lean into travel direction, inspect lean-in, recoil decay */
      const leanTarget = phase.name === "track" || phase.name === "dive"
        ? Math.max(-16, Math.min(16, raccoon.vx * 0.045))
        : phase.name === "inspect" ? 6 : 0;
      raccoon.bodyRot += (leanTarget - raccoon.bodyRot) * Math.min(1, dt * 6);
      raccoon.recoil *= 1 - 6 * dt;

      if (heldSpec) positionHeld();
      setRigTransform();
    };

    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(captionTimer);
      overlay.remove();
    };
  }, [reduced]);

  if (reduced) {
    /* static composed poster: the whole story in one frame, no motion */
    const staticCard = (sp: Spec, x: number, y: number, scale: number, dim: boolean, extra?: CSSProperties) => (
      <div
        key={`${sp.id}-${x}`}
        className={`card${sp.gem && !dim ? " gem-card" : ""}`}
        style={{
          backgroundImage: artURI(sp),
          transform: `translate3d(${x - CARD_W / 2}px, ${y}px, 0) scale(${scale})`,
          transformOrigin: "50% 100%",
          filter: dim ? "brightness(0.72) saturate(0.85)" : undefined,
          ...extra,
        }}
      />
    );
    const beltTy = TOP_BELT_Y - 1 - CARD_H;
    const botTy = BOT_BELT_Y - 1 - CARD_H;
    return (
      <div className="machine-wrap">
        <div className="machine" style={{ transform: "scale(1)" }}>
          <div className="belt-zone bt"><div className="belt-dots" /></div>
          <div className="belt-zone bb1"><div className="belt-dots" /></div>
          <div className="belt-zone bb2"><div className="belt-dots" /></div>
          {[60, 142, 224, 306, 388, 470, 634, 716, 798, 880, 962, 1044].map((x, i) =>
            staticCard(JUNK[i % JUNK.length], x, beltTy, TOP_SCALE, true)
          )}
          {staticCard(GEMS[3], 520, 330, 0.95, true, { transformOrigin: "50% 50%", zIndex: 17 })}
          {staticCard(GEMS[0], 380, botTy, BOT_SCALE, false)}
          <div className="hit-counter">
            <div className="hc-label">scanned</div><div className="hc-scan">087</div>
            <div className="hc-label">worth your time</div><div className="hc-gems">02</div>
          </div>
          <div className="phone">
            <div className="phone-screen">
              <div className="phone-island" />
              <div className="phone-status"><span>9:41</span></div>
              <div className="phone-body">
                <div className="phone-tag">hoardr</div>
                <div className="phone-count">02</div>
                <div className="phone-count-label">worth your time</div>
                <div className="phone-scanned">of 087 scanned</div>
                <div className="phone-alert">
                  <div className="pa-title">{GEMS[0].title}</div>
                  <div className="pa-verdict">{GEMS[0].verdict}</div>
                  <div className="pa-score">score {GEMS[0].score}/100</div>
                </div>
              </div>
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/mascot/raccoon-dangle-640.webp"
            alt=""
            className="raccoon-static"
            style={{ position: "absolute", left: 560 - RACCOON_W / 2, top: 28, width: RACCOON_W, zIndex: 25 }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="machine-wrap" ref={wrapRef}>
      <div className="machine" ref={machineRef} />
    </div>
  );
}
