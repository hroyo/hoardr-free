"use client";

import { useEffect, useRef } from "react";
import "./machine.css";

/* --------------------------------------------------------------------
   The Raccoon at Work v2 — the sorting line.
   Dual converging belts carry a stream of listing photos toward a big
   central phone. The raccoon patrols the rail and snatches junk off the
   moving lines; gems survive and slide into the phone.
   Internal coordinate space: 1200 x 620 units.
-------------------------------------------------------------------- */

const JUNK = [
  { title: "free dirt", meta: "curb alert · 2mi" },
  { title: "half a kayak", meta: "craigslist · 4mi" },
  { title: "couch — must go TODAY", meta: "freecycle · 1mi" },
  { title: "broken printer", meta: "slightly haunted · 3mi" },
  { title: "mystery cables, box of", meta: "craigslist · 2mi" },
  { title: "partially working microwave", meta: "curb alert · 5mi" },
  { title: "1960s fridge VERY heavy", meta: "you carry · 6mi" },
  { title: "one rollerblade (left)", meta: "freecycle · 1mi" },
  { title: "mattress, no questions", meta: "curb alert · 2mi" },
  { title: "crt tv — you carry", meta: "craigslist · 7mi" },
  { title: "tax documents 1994", meta: "freecycle · 3mi" },
  { title: "uncleaned fish tank", meta: "curb alert · 4mi" },
  { title: "lava lamp, doesn't heat", meta: "craigslist · 2mi" },
  { title: "exercise bike (clothes rack)", meta: "freecycle · 5mi" },
  { title: "300 piece puzzle, 298 pieces", meta: "curb alert · 1mi" },
  { title: "beige computer monitor", meta: "craigslist · 6mi" }
];

const GEMS = [
  { title: "mid-century teak lamp", verdict: "works. worth ~$90.", score: 94 },
  { title: "herman miller aeron", verdict: "size b, mesh intact.", score: 96 },
  { title: "leica m3 — sticky shutter", verdict: "$40 fix, $900 body.", score: 97 },
  { title: "vinyl lot, 200+ jazz lps", verdict: "pressings verified.", score: 91 },
  { title: "miele espresso machine", verdict: "descaled, one owner.", score: 93 }
];

/* ---------- procedural listing "photos" — crude geometric covers ---------- */
function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967295; };
}

const JUNK_BG = ["#6b5f45", "#5a5348", "#6e6248", "#57503f", "#665c42", "#5f5844"]; /* tokens:allow */
const JUNK_FG = ["#8a7f63", "#7d735c", "#948a6c", "#6b6046"]; /* tokens:allow */
const GEM_BG = ["#2d5f8a", "#2f7d5a", "#8a4a2d", "#5a3d7a", "#a3742d"]; /* tokens:allow */
const GEM_FG = ["#e2b53a", "#e7a3b3", "#58b7c4", "#bcd35a", "#efe9dc"]; /* tokens:allow */

function artURI(title: string, isGem: boolean) {
  const rnd = hashStr(title);
  const bg = (isGem ? GEM_BG : JUNK_BG)[Math.floor(rnd() * (isGem ? GEM_BG : JUNK_BG).length)];
  const fg = (isGem ? GEM_FG : JUNK_FG)[Math.floor(rnd() * (isGem ? GEM_FG : JUNK_FG).length)];
  const fg2 = (isGem ? GEM_FG : JUNK_FG)[Math.floor(rnd() * (isGem ? GEM_FG : JUNK_FG).length)];
  const w = 192, h = 136;
  let shapes = "";
  const kind = Math.floor(rnd() * 4);
  if (kind === 0) {
    const cw = 40 + rnd() * 60;
    shapes = `<circle cx="${60 + rnd() * 70}" cy="${50 + rnd() * 40}" r="${cw / 2}" fill="${fg}"/><rect x="${20 + rnd() * 60}" y="${80 + rnd() * 20}" width="${60 + rnd() * 50}" height="${14 + rnd() * 12}" fill="${fg2}"/>`;
  } else if (kind === 1) {
    shapes = `<rect x="${30 + rnd() * 40}" y="${25 + rnd() * 30}" width="${50 + rnd() * 60}" height="${45 + rnd() * 40}" rx="4" fill="${fg}"/><circle cx="${130 + rnd() * 30}" cy="${40 + rnd() * 30}" r="${12 + rnd() * 14}" fill="${fg2}"/>`;
  } else if (kind === 2) {
    const x = 60 + rnd() * 60;
    shapes = `<polygon points="${x},${30 + rnd() * 20} ${x + 45},${100 + rnd() * 20} ${x - 45},${100 + rnd() * 20}" fill="${fg}"/><rect x="${x - 8}" y="${95}" width="16" height="30" fill="${fg2}"/>`;
  } else {
    let bars = "";
    for (let i = 0; i < 4; i++) bars += `<rect x="${25 + i * 38 + rnd() * 8}" y="${30 + rnd() * 30}" width="${16 + rnd() * 14}" height="${70 + rnd() * 20}" fill="${i % 2 ? fg : fg2}"/>`;
    shapes = bars;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${shapes}<rect width="${w}" height="${h}" fill="black" opacity="0.08"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/* ---------- layout constants (machine units) ---------- */
const BELT_Y = 500;
const CARD_W = 96;
const CARD_H = 68;
const SPEED = 52;
const PHONE_L = 480;
const PHONE_R = 720;
const GRAB_LEN = 305;
const HOVER_LEN = 130;
const RAC_W = 210;
const TRAVEL_V = 820;
const LEN_DOWN = 620;
const LEN_UP = 700;

type Item = {
  el: HTMLDivElement;
  x: number;
  side: "L" | "R";
  isGem: boolean;
  data: { title: string; meta: string; verdict?: string; score?: number };
  absorbT: number; // 0 riding, >0 absorb progress
  dead: boolean;
};

type Particle = {
  el: HTMLDivElement;
  x: number; y: number; vx: number; vy: number;
  r: number; rv: number;
};

export default function RaccoonMachine() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const machineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const machine = machineRef.current;
    if (!wrap || !machine) return;
    const scene: HTMLDivElement = machine;

    const rescale = () => {
      machine.style.transform = `scale(${wrap.clientWidth / 1200})`;
    };
    rescale();
    const ro = new ResizeObserver(rescale);
    ro.observe(wrap);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return () => ro.disconnect();

    /* ---------- element handles ---------- */
    const rig = scene.querySelector<HTMLDivElement>(".rig")!;
    const pendulum = scene.querySelector<HTMLDivElement>(".pendulum")!;
    const wire = scene.querySelector<HTMLDivElement>(".wire")!;
    const raccoon = scene.querySelector<HTMLDivElement>(".raccoon")!;
    const scannedEl = scene.querySelector<HTMLSpanElement>("[data-scanned]")!;
    const worthEl = scene.querySelector<HTMLSpanElement>("[data-worth]")!;
    const dotsL = scene.querySelector<HTMLDivElement>(".belt-dots.bl")!;
    const dotsR = scene.querySelector<HTMLDivElement>(".belt-dots.br")!;
    const phone = scene.querySelector<HTMLDivElement>(".phone")!;
    const phoneCount = phone.querySelector<HTMLDivElement>(".phone-count")!;
    const phoneScanned = phone.querySelector<HTMLDivElement>(".phone-scanned")!;
    const paTitle = phone.querySelector<HTMLDivElement>(".pa-title")!;
    const paVerdict = phone.querySelector<HTMLDivElement>(".pa-verdict")!;
    const paScore = phone.querySelector<HTMLDivElement>(".pa-score")!;
    const flashL = scene.querySelector<HTMLDivElement>(".scanflash.fl")!;
    const flashR = scene.querySelector<HTMLDivElement>(".scanflash.fr")!;
    const caption = scene.querySelector<HTMLDivElement>(".caption")!;

    /* ---------- state ---------- */
    let scanned = 88;
    let worth = 2;
    let rigX = 600;
    let len = HOVER_LEN;
    let swayAmp = 1.5;
    let beltOffL = 0;
    let beltOffR = 0;
    let beltPaused = false;
    let junkIdx = Math.floor(Math.random() * JUNK.length);
    let gemIdx = 0;
    const items: Item[] = [];
    const particles: Particle[] = [];
    let receiptEl: HTMLDivElement | null = null;

    const paintCounters = () => {
      scannedEl.textContent = String(scanned).padStart(3, "0");
      worthEl.textContent = String(worth).padStart(2, "0");
      phoneCount.textContent = String(worth);
      phoneScanned.textContent = `of ${scanned} scanned`;
    };
    paintCounters();

    /* ---------- card factory ---------- */
    function makeCard(data: Item["data"], isGem: boolean) {
      const el = document.createElement("div");
      el.className = isGem ? "card gem-card" : "card";
      el.style.width = `${CARD_W}px`;
      el.style.height = `${CARD_H}px`;
      el.style.backgroundImage = artURI(data.title, isGem);
      el.style.backgroundSize = "cover";
      el.dataset.title = data.title;
      el.dataset.meta = data.meta;
      if (isGem) {
        const scan = document.createElement("div");
        scan.className = "scanline";
        el.appendChild(scan);
      }
      scene.appendChild(el);
      return el;
    }

    let nextSide: "L" | "R" = "L";
    function spawnItem() {
      /* alternate sides, enforce minimum spacing so cards never overlap */
      const side = nextSide;
      nextSide = nextSide === "L" ? "R" : "L";
      const EDGE = side === "L" ? -CARD_W - 30 : 1200 + 30;
      const tooClose = items.some((it) => !it.dead && it.side === side &&
        (side === "L" ? it.x < EDGE + CARD_W + 26 : it.x > EDGE - CARD_W - 26));
      if (tooClose) return;
      const isGem = Math.random() < 0.18;
      const data = isGem
        ? { ...GEMS[gemIdx++ % GEMS.length], meta: "verified keeper" }
        : { ...JUNK[junkIdx++ % JUNK.length] };
      const el = makeCard(data, isGem);
      el.style.zIndex = "19"; // slides behind the phone edge when absorbed
      items.push({ el, x: EDGE, side, isGem, data, absorbT: 0, dead: false });
    }

    /* seed both belts so the river is flowing from the first frame */
    const seedSpots: Array<["L" | "R", number]> = [["L", 30], ["L", 190], ["R", 1170], ["R", 1010], ["L", 330], ["R", 860]];
    for (const [side, x] of seedSpots) {
      const isGem = Math.random() < 0.18;
      const data = isGem
        ? { ...GEMS[gemIdx++ % GEMS.length], meta: "verified keeper" }
        : { ...JUNK[junkIdx++ % JUNK.length] };
      const el = makeCard(data, isGem);
      el.style.zIndex = "19";
      items.push({ el, x, side, isGem, data, absorbT: 0, dead: false });
    }

    /* ---------- particles (tossed junk) ---------- */
    function fling(el: HTMLDivElement, x: number, y: number, side: "L" | "R") {
      const dir = side === "L" ? -1 : 1;
      /* depth play: some cards fly in front of the phone, some behind */
      el.style.zIndex = Math.random() < 0.5 ? "8" : "45";
      particles.push({
        el, x, y,
        vx: dir * (180 + Math.random() * 260),
        vy: -(420 + Math.random() * 300),
        r: Math.random() * 30 - 15,
        rv: (Math.random() - 0.5) * 1400
      });
    }

    /* ---------- receipt ---------- */
    function closeReceipt() {
      if (receiptEl) {
        receiptEl.remove();
        receiptEl = null;
        beltPaused = false;
      }
    }
    function openReceipt(it: Item) {
      closeReceipt();
      beltPaused = true;
      const el = document.createElement("div");
      el.className = "receipt";
      el.innerHTML =
        `<div class="r-head">KEEPER RECEIPT</div>` +
        `<div class="r-row"><span>item</span><b>${it.data.title}</b></div>` +
        `<div class="r-row"><span>verdict</span><b>${it.data.verdict ?? ""}</b></div>` +
        `<div class="r-row"><span>score</span><b>${it.data.score ?? 0}/100</b></div>` +
        `<div class="r-row"><span>scanned before it</span><b>${scanned}</b></div>` +
        `<div class="r-foot">every verdict is auditable</div>`;
      const rx = Math.min(Math.max(it.x - 60, 20), 1200 - 250);
      el.style.left = `${rx}px`;
      el.style.top = `${BELT_Y - 220}px`;
      scene.appendChild(el);
      receiptEl = el;
    }

    const onClick = (e: MouseEvent) => {
      const gemEl = (e.target as HTMLElement).closest(".gem-card");
      if (gemEl) {
        const it = items.find((i) => i.el === gemEl);
        if (it && !receiptEl) openReceipt(it);
        else closeReceipt();
      } else if (!(e.target as HTMLElement).closest(".receipt")) {
        closeReceipt();
      }
    };
    scene.addEventListener("click", onClick);

    /* ---------- hover captions — image-only cards, text on hover ---------- */
    const onMove = (e: MouseEvent) => {
      const cardEl = (e.target as HTMLElement).closest(".card");
      if (cardEl) {
        const t = (cardEl as HTMLElement).dataset.title ?? "";
        const m = (cardEl as HTMLElement).dataset.meta ?? "";
        caption.textContent = `${t} — ${m}`;
        caption.style.opacity = "1";
      } else {
        caption.style.opacity = "0";
      }
    };
    scene.addEventListener("mousemove", onMove);

    /* ---------- raccoon brain ---------- */
    type Brain = "idle" | "chase" | "rise";
    let brain: Brain = "idle";
    let target: Item | null = null;
    let held: { el: HTMLDivElement; side: "L" | "R" } | null = null;

    const moveToward = (cur: number, tgt: number, maxStep: number) => {
      const d = tgt - cur;
      return Math.abs(d) <= maxStep ? tgt : cur + Math.sign(d) * maxStep;
    };

    function urgency(it: Item) {
      /* seconds until the junk reaches the phone edge — smaller = more urgent */
      return it.side === "L" ? (PHONE_L - CARD_W - 8 - it.x) / SPEED : (it.x - (PHONE_R + 8)) / SPEED;
    }

    function pickTarget(): Item | null {
      let best: Item | null = null;
      let bestU = Infinity;
      for (const it of items) {
        if (it.isGem || it.dead || it.absorbT > 0) continue;
        const u = urgency(it);
        if (u > 3.4) continue; /* let it ride — only dive in for last-second saves */
        if (u < bestU) { bestU = u; best = it; }
      }
      return best;
    }

    /* ---------- main loop ---------- */
    let last = performance.now();
    let swayT = 0;
    let spawnTimer = 0.8;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      swayT += dt;

      /* spawn stream */
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = 1.15 + Math.random() * 0.6;
        spawnItem();
      }

      /* belt dots scroll — both flow toward the center phone */
      if (!beltPaused) {
        beltOffL = (beltOffL + SPEED * dt) % 22;
        beltOffR = (beltOffR - SPEED * dt) % 22;
        dotsL.style.backgroundPositionX = `${beltOffL}px`;
        dotsR.style.backgroundPositionX = `${beltOffR}px`;
      }

      /* items on the belts */
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.dead) { items.splice(i, 1); continue; }

        if (it.absorbT > 0) {
          /* sliding into the phone */
          it.absorbT += dt * 2.4;
          const k = Math.min(1, it.absorbT);
          const ease = k * k * (3 - 2 * k);
          const targetX = it.side === "L" ? PHONE_L + 30 : PHONE_R - 30 - CARD_W;
          const x = it.x + (targetX - it.x) * ease;
          const scale = 1 - ease * 0.85;
          it.el.style.transform = `translate(${x}px, ${BELT_Y - CARD_H - 6}px) scale(${scale})`;
          it.el.style.opacity = String(1 - ease);
          if (k >= 1) {
            it.el.remove();
            items.splice(i, 1);
            scanned++;
            worth++;
            paintCounters();
            paTitle.textContent = it.data.title;
            paVerdict.textContent = it.data.verdict ?? "";
            paScore.textContent = `score ${it.data.score}/100 · just now`;
            phone.classList.remove("flash");
            void phone.offsetWidth;
            phone.classList.add("flash");
            const flash = it.side === "L" ? flashL : flashR;
            flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: "ease-out" });
          }
          continue;
        }

        if (!beltPaused) it.x += (it.side === "L" ? SPEED : -SPEED) * dt;

        /* gems reach the phone edges */
        if (it.isGem) {
          if (it.side === "L" && it.x + CARD_W >= PHONE_L - 2) it.absorbT = dt * 2.4;
          if (it.side === "R" && it.x <= PHONE_R + 2) it.absorbT = dt * 2.4;
          if (it.absorbT > 0 && receiptEl) closeReceipt();
        } else {
          /* junk must never enter the phone — edge safety net (raccoon was too late) */
          const atEdge = it.side === "L" ? it.x + CARD_W >= PHONE_L - 2 : it.x <= PHONE_R + 2;
          if (atEdge) {
            it.el.remove();
            items.splice(i, 1);
            if (target === it) target = null;
            scanned++;
            paintCounters();
            continue;
          }
        }

        it.el.style.transform = `translate(${it.x}px, ${BELT_Y - CARD_H - 6}px)`;
      }

      /* ---------- raccoon brain ---------- */
      if (brain === "idle") {
        target = pickTarget();
        if (target) {
          brain = "chase";
          swayAmp = 3.5;
        } else {
          /* drift back above the phone, hang loose */
          rigX = moveToward(rigX, 600, 130 * dt);
          len = moveToward(len, HOVER_LEN, 120 * dt);
          swayAmp = 1.5;
        }
      }

      if (brain === "chase" && target) {
        if (target.dead || target.absorbT > 0) {
          target = null;
          brain = "idle";
        } else {
          const tx = target.x + CARD_W / 2;
          rigX = moveToward(rigX, tx, TRAVEL_V * dt);
          const aligned = Math.abs(rigX - tx) < 34;
          if (aligned) {
            len = moveToward(len, GRAB_LEN, LEN_DOWN * dt);
          } else {
            len = moveToward(len, HOVER_LEN, 200 * dt);
          }
          if (len >= GRAB_LEN - 4 && aligned) {
            /* snatch! */
            target.dead = true;
            const el = target.el;
            el.style.zIndex = "28";
            held = { el, side: target.side };
            scanned++;
            paintCounters();
            target = null;
            brain = "rise";
            swayAmp = 4;
          }
        }
      } else if (brain === "chase" && !target) {
        brain = "idle";
      }

      if (brain === "rise" && held) {
        len = moveToward(len, HOVER_LEN, LEN_UP * dt);
        held.el.style.transform = `translate(${rigX - CARD_W / 2}px, ${len - 24}px) rotate(${Math.sin(swayT * 2.6) * 4}deg)`;
        if (len <= HOVER_LEN + 6) {
          /* fling it offscreen — it falls all the way past the bottom */
          fling(held.el, rigX - CARD_W / 2, len - 24, held.side);
          held = null;
          brain = "idle";
        }
      }

      /* ---------- particles ---------- */
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vy += 1500 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.rv * dt;
        /* no mid-air fade — cards fall all the way past the bottom edge */
        if (p.y > 700 || p.x < -240 || p.x > 1440) {
          p.el.remove();
          particles.splice(i, 1);
          continue;
        }
        p.el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
      }

      /* ---------- raccoon rig render ---------- */
      const sway = Math.sin(swayT * 2.6) * swayAmp;
      pendulum.style.transform = `rotate(${sway}deg)`;
      rig.style.transform = `translateX(${rigX}px)`;
      wire.style.height = `${len}px`;
      raccoon.style.transform = `translate(${-RAC_W / 2}px, ${len}px)`;

      requestAnimationFrame(tick);
    };
    const raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.removeEventListener("click", onClick);
      scene.removeEventListener("mousemove", onMove);
      items.forEach((i) => i.el.remove());
      particles.forEach((p) => p.el.remove());
      receiptEl?.remove();
    };
  }, []);

  /* static shell — also the no-JS / reduced-motion composition */
  return (
    <div className="machine-wrap" ref={wrapRef}>
      <div className="machine" ref={machineRef}>
        {/* hit counters */}
        <div className="hit-counter" aria-hidden="true">
          <div><span data-scanned>088</span> <span className="hc-label">scanned</span></div>
          <div className="hc-gems"><span data-worth>02</span> <span className="hc-label">worth your time</span></div>
        </div>

        {/* rail + rig */}
        <div className="rail" />
        <div className="rig" style={{ transform: "translateX(600px)" }}>
          <div className="rig-car" />
          <div className="pendulum" style={{ transformOrigin: "0 0" }}>
            <div className="wire" style={{ height: 130 }} />
            <div className="raccoon" style={{ width: 210, transform: "translate(-105px, 130px)" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mascot/raccoon-dangle-640.webp" alt="" width={210} height={146} />
            </div>
          </div>
        </div>

        {/* belts — converging toward the central phone */}
        <div className="belt-leg" style={{ left: 60 }} />
        <div className="belt-leg" style={{ left: 430 }} />
        <div className="belt-leg" style={{ left: 768 }} />
        <div className="belt-leg" style={{ left: 1130 }} />
        <div className="belt-zone bl"><div className="belt-dots bl" /></div>
        <div className="belt-zone br"><div className="belt-dots br" /></div>

        {/* scan flashes at the phone edges */}
        <div className="scanflash fl" style={{ left: 474, top: 420 }} />
        <div className="scanflash fr" style={{ left: 720, top: 420 }} />

        {/* central phone */}
        <div className="phone">
          <div className="phone-screen">
            <div className="phone-tag">keeper alert</div>
            <div className="phone-count">2</div>
            <div className="phone-count-label">worth your time this week</div>
            <div className="phone-scanned">of 88 scanned</div>
            <div className="phone-alert">
              <div className="pa-title">herman miller aeron</div>
              <div className="pa-verdict">size b, mesh intact.</div>
              <div className="pa-score">score 96/100 · just now</div>
            </div>
          </div>
        </div>

        {/* hover caption strip */}
        <div className="caption" aria-hidden="true" />
      </div>
    </div>
  );
}
