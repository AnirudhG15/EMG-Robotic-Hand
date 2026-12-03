import * as THREE from 'three';
import gsap from 'gsap';
import ScrollTrigger from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { createExplorer, REDUCED } from './three/explorer.js';
import { HAND_INFO } from './data/hand-info.js';
import { PARTS, GROUPS, GROUP_HEX, DECISIONS, CHAIN } from './data/parts.js';
import { createCircuit } from './circuit.js';
import { SCHEMATICS } from './data/schematics.js';

gsap.registerPlugin(ScrollTrigger);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ===================================================== shared render loop */
// One rAF for both canvases. A canvas inside a hidden tab measures 0×0, so the
// visibility test skips it and the parts viewer costs nothing until opened.

const scenes = [];
function onScreen(canvas) {
  const r = canvas.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  return r.bottom > -200 && r.top < window.innerHeight + 200;
}
/* --------------------------------------------------------- smooth scroll */
// A wheel notch is a jump, not a movement: the browser applies the whole delta
// on one frame, so the model's explode and the camera move arrive as a step and
// then ease out of it. Scrub smoothing hid some of that but could not fix the
// input itself. Lenis interpolates the scroll position instead, so a notch
// becomes a short ramp and everything driven by scroll -- the teardown, the
// camera, the chapters -- follows a continuous value.
//
// It runs on the page's own rAF rather than its internal one, so the scroll
// position is settled before the frame that reads it, and there is exactly one
// loop driving the whole page.
const lenis = REDUCED ? null : new Lenis({
  duration: 1.05,
  // A long, flat ease. Anything springy reads as lag on a trackpad, where the
  // input is already continuous.
  easing: (t) => 1 - Math.pow(1 - t, 3),
  wheelMultiplier: 0.9,
  // Touch scrolling is already smooth and momentum-based; taking it over makes
  // a phone feel worse, not better.
  smoothWheel: true,
  syncTouch: false,
});

// Lenis drives the real window scroll, so ScrollTrigger reads the right value
// already and only needs telling when it changed. A scrollerProxy on top of
// that would be a second source of truth for the same number.
if (lenis) lenis.on('scroll', ScrollTrigger.update);

/* --------------------------------------------------------------- rails */
// The signal path down the page margins. It runs on the same frame loop as
// everything else, gets scroll progress for which amplifier stage to draw, and
// scroll velocity for how fast the charge moves.
const rails = createCircuit($('#rails'), { reduced: REDUCED });
let lastScroll = 0;
let flow = 0;

function loop(t) {
  if (lenis) lenis.raf(t);
  const dt = Math.min(64, t - (loop.last || t - 16.7));
  loop.last = t;

  const y = window.scrollY;
  const doc = document.documentElement.scrollHeight - window.innerHeight;
  // Velocity decays rather than snapping back, so the current coasts to a stop
  // the way it would in something with inductance.
  flow += (Math.min(1, Math.abs(y - lastScroll) / 42) - flow) * (1 - Math.exp(-dt * 0.006));
  lastScroll = y;
  rails.setFlow(flow);
  rails.setProgress(doc > 0 ? y / doc : 0);
  rails.frame(dt);

  for (const s of scenes) if (onScreen(s.canvas)) s.frame(t);
  requestAnimationFrame(loop);
}
window.addEventListener('resize', () => rails.resize(), { passive: true });

/* ============================================================= explorer */

const stageCanvas = $('#hand-canvas');
const hint = $('#hover-hint');
const inspect = $('#inspect');
const stats = $('#stage-stats');
let scrollP = 0;   // teardown progress, 0..1
const cue = $('.scroll-cue');

let lastPointer = { x: 0, y: 0 };
stageCanvas.addEventListener('pointermove', (e) => {
  lastPointer = { x: e.clientX, y: e.clientY };
}, { passive: true });

function showHint(info) {
  if (!info) { hint.hidden = true; return; }
  const r = stageCanvas.getBoundingClientRect();
  hint.hidden = false;
  hint.textContent = info.label;
  hint.style.setProperty('--hint-hue', `#${info.hue.toString(16).padStart(6, '0')}`);
  hint.style.left = `${lastPointer.x - r.left}px`;
  hint.style.top = `${lastPointer.y - r.top}px`;
}

function showInspect(info) {
  const open = !!info;
  stats.setAttribute('data-hidden', String(open || scrollP > 0.06));
  document.body.setAttribute('data-selected', String(open));
  if (!open) { inspect.hidden = true; return; }

  const d = HAND_INFO[info.info];
  if (!d) { inspect.hidden = true; return; }
  const hue = `#${info.hue.toString(16).padStart(6, '0')}`;

  inspect.hidden = false;
  inspect.style.setProperty('--sel-hue', hue);
  $('#inspect-kind').textContent = d.kind;
  $('#inspect-title').textContent = info.label || d.title;
  $('#inspect-body').textContent = d.body;
  $('#inspect-why').textContent = d.why;
  $('#inspect-facts').innerHTML = d.facts
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  if (!REDUCED) {
    gsap.fromTo(inspect,
      { opacity: 0, x: 24 },
      { opacity: 1, x: 0, duration: 0.42, ease: 'power3.out' });
  }
}

/* ---------------------------------------------------------- parts index */

const SUB_LABEL = {
  shell: 'Forearm', wrist: 'Wrist', palm: 'Palm', finger: 'Digits',
  cover: 'Covers', servo: 'Actuation', tendon: 'Tendons',
  electronics: 'Electronics', hardware: 'Hardware',
};
const SUB_ORDER = ['finger', 'cover', 'palm', 'wrist', 'shell', 'servo', 'tendon', 'electronics', 'hardware'];

const indexPanel = $('#index');
const indexList = $('#index-list');
const indexBtn = $('#ctl-index');
const loader = $('#loader');

function buildIndex(parts) {
  const hex = (h) => `#${h.toString(16).padStart(6, '0')}`;
  const groups = new Map();
  for (const p of parts) {
    if (!groups.has(p.sub)) groups.set(p.sub, []);
    groups.get(p.sub).push(p);
  }
  indexList.innerHTML = SUB_ORDER
    .filter((sub) => groups.has(sub))
    .map((sub) => {
      const rows = groups.get(sub).map((p) => `
        <button type="button" class="index-item" role="option" aria-selected="false"
                data-id="${p.id}" style="--i-hue: ${hex(p.hue)}">
          <span class="index-swatch" aria-hidden="true"></span>${p.label}
        </button>`).join('');
      const h = hex(groups.get(sub)[0].hue);
      return `<p class="index-group" style="--g-hue: ${h}">${SUB_LABEL[sub] || sub} · ${groups.get(sub).length}</p>${rows}`;
    }).join('');
}

indexList.addEventListener('click', (e) => {
  const b = e.target.closest('.index-item');
  if (b) explorer.selectById(b.dataset.id);
});
indexList.addEventListener('pointerover', (e) => {
  const b = e.target.closest('.index-item');
  explorer.hoverById(b ? b.dataset.id : null);
});
indexList.addEventListener('pointerleave', () => explorer.hoverById(null));
// Keyboard users get the same preview as the mouse.
indexList.addEventListener('focusin', (e) => {
  const b = e.target.closest('.index-item');
  if (b) explorer.hoverById(b.dataset.id);
});

function toggleIndex(open) {
  indexPanel.hidden = !open;
  indexBtn.setAttribute('aria-expanded', String(open));
  document.body.setAttribute('data-index-open', String(open));
  if (open && !REDUCED) {
    gsap.fromTo(indexPanel, { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.34, ease: 'power3.out' });
  }
}
indexBtn.addEventListener('click', () => toggleIndex(indexPanel.hidden));
$('#index-close').addEventListener('click', () => toggleIndex(false));

/* ---------------------------------------------------------------- scene */

const explorer = createExplorer(stageCanvas, {
  onHover: showHint,
  onSelect: (info) => {
    showInspect(info);
    if (info) xrayBtn.setAttribute('aria-pressed', String(info.sub === 'electronics' || xray));
    $$('.index-item').forEach((b) => b.setAttribute(
      'aria-selected', String(!!info && b.dataset.id === info.id)));
  },
  onReady: (parts) => {
    buildIndex(parts);
    loader.setAttribute('data-done', 'true');
    setTimeout(() => { loader.hidden = true; }, 700);
  },
  onError: () => {
    loader.querySelector('p').textContent = 'Could not load the model';
  },
});
scenes.push({ canvas: stageCanvas, frame: explorer.frame });
// dev-only probes: tools/*.mjs drive the camera and measure the assembly
if (import.meta.env.DEV) {
  window.__explorer = explorer;
  window.__THREE = THREE;
  window.__lenis = lenis;
}

$('#inspect-close').addEventListener('click', () => explorer.select(null));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') explorer.select(null);
});

const xrayBtn = $('#ctl-xray');
let xray = false;
xrayBtn.addEventListener('click', () => {
  xray = !xray;
  xrayBtn.setAttribute('aria-pressed', String(xray));
  explorer.setXray(xray ? 1 : 0);
});

$('#ctl-zoom-in').addEventListener('click', () => explorer.zoomBy(0.78));
$('#ctl-zoom-out').addEventListener('click', () => explorer.zoomBy(1 / 0.78));

// Reset means the view the page opens on: camera home, nothing selected,
// x-ray off -- and, if the arm has been scrolled apart, scrolled back to the
// top so it reassembles. Resetting only the camera mid-teardown left the arm
// in pieces and the button looked dead.
$('#ctl-reset').addEventListener('click', () => {
  explorer.resetView();
  xray = false;
  xrayBtn.setAttribute('aria-pressed', 'false');
  explorer.setXray(0);
  toggleIndex(false);
  if (window.scrollY > 4) {
    if (lenis) lenis.scrollTo(0, { duration: 1.6 });
    else window.scrollTo({ top: 0, behavior: 'auto' });
  }
});

// GSAP freezes its own timeline when a frame takes longer than 500 ms, on the
// assumption that the tab was backgrounded and the elapsed time is bogus. This
// page can genuinely blow past that on its first frames -- decoding a two-megabyte
// mesh pack, compiling the post-processing shaders -- and when it does, an intro
// tween never advances. That left the stage controls stuck at the opacity they
// started at, which is zero: on a slow machine the buttons simply never appeared.
gsap.ticker.lagSmoothing(1400, 22);

if (!REDUCED) {
  // fromTo, not from. A `from` tween that never runs leaves the element at its
  // start value, so any hiccup hides the controls permanently; naming the end
  // state means the worst case is that they appear without animating.
  gsap.fromTo('.stage-head > *',
    { y: 26, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.9, stagger: 0.09, ease: 'power3.out', delay: 0.2,
      clearProps: 'transform,opacity' });
  gsap.fromTo('.stage-controls',
    { opacity: 0 },
    { opacity: 1, duration: 0.8, delay: 0.9, ease: 'power2.out', clearProps: 'opacity' });
}

/* -------------------------------------------------- scroll drives explode */

const stageEl = $('.stage');
const chapters = $('#chapters');
const stageHead = $('.stage-head');

// Four chapters across the track, with a lead-in before the first so the hero
// is not interrupted the instant the page moves.
const CHAP_START = 0.14;
const chapterAt = (p) => (p < CHAP_START ? -1
  : Math.min(3, Math.floor(((p - CHAP_START) / (1 - CHAP_START)) * 4)));

let lastChapter = -2;

ScrollTrigger.create({
  trigger: '#build',
  start: 'top top',
  end: 'bottom bottom',
  // Lenis already ramps the input, so the scrub only has to take the edge off
  // the last of it. Left at 1.1 the two smoothings stack and the model lags a
  // second behind the page.
  scrub: REDUCED ? false : 0.55,
  onUpdate: (self) => {
    const p = self.progress;
    explorer.setExplode(p);
    // The teardown is also a camera move: the model turns about a third of a
    // turn and settles a little lower as it opens, so the parts that separate
    // last are not hidden behind the ones that went first.
    explorer.setScrollPose(p);
    cue.setAttribute('data-hidden', String(p > 0.02));
    // The headline figures belong to the hero; once the teardown starts the
    // model needs the bottom of the frame.
    scrollP = p;
    stats.setAttribute('data-hidden', String(p > 0.06 || document.body.dataset.selected === 'true'));

    // The headline steps aside once parts start moving through where it sits,
    // and the chapter narration takes over that space.
    // The headline has to be fully gone before the first chapter arrives, not
    // merely faint: two overlapping paragraphs at low opacity read as a bug.
    const headOut = Math.max(0, 1 - p * 9);
    stageHead.style.opacity = String(headOut);
    stageHead.style.visibility = headOut < 0.01 ? 'hidden' : 'visible';
    stageHead.style.transform = `translateY(${-p * 46}px)`;
    // The bottom haze lifts as the model opens — half the parts travel down
    // into it, and hiding them there would defeat the whole scroll.
    stageEl.style.setProperty('--stage-fade', (1 - p * 0.88).toFixed(3));

    const c = chapterAt(p);
    if (c !== lastChapter) {
      lastChapter = c;
      chapters.setAttribute('data-active', String(c));
    }
  },
});

const nav = $('#nav');
ScrollTrigger.create({
  start: 'top -40',
  onUpdate: (self) => nav.setAttribute('data-scrolled', String(self.scroll() > 40)),
});

/* ================================================================= tabs */

const tablist = $('#tablist');
const tabs = $$('[role="tab"]', tablist);
const panels = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')));

function selectTab(id, { focus = false } = {}) {
  tabs.forEach((t, i) => {
    const on = t.id === `tab-${id}`;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    panels[i].hidden = !on;
    if (on && focus) t.focus();
  });
  // Panel heights differ, so every pinned trigger below needs remeasuring.
  ScrollTrigger.refresh();

  // Content animates on tab switch rather than on scroll: a panel that starts
  // hidden never fires a scroll trigger, and would open at zero opacity.
  if (REDUCED) return;
  const panel = panels[tabs.findIndex((t) => t.id === `tab-${id}`)];
  if (!panel) return;
  gsap.fromTo(panel.children,
    { opacity: 0, y: 18 },
    { opacity: 1, y: 0, duration: 0.5, stagger: 0.07, ease: 'power3.out', clearProps: 'transform' });
}

tablist.addEventListener('click', (e) => {
  const t = e.target.closest('[role="tab"]');
  if (t) selectTab(t.id.replace('tab-', ''));
});

tablist.addEventListener('keydown', (e) => {
  const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  let n = null;
  if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
  if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
  if (e.key === 'Home') n = 0;
  if (e.key === 'End') n = tabs.length - 1;
  if (n === null) return;
  e.preventDefault();
  selectTab(tabs[n].id.replace('tab-', ''), { focus: true });
});

// Every programmatic jump has to go through Lenis. Left as native smooth
// scrolls they fight it -- the browser animates the real scroll position while
// Lenis animates its own, and the page stutters between the two.
function scrollToTarget(target) {
  if (lenis) { lenis.scrollTo(target, { offset: -12, duration: 1.1 }); return; }
  if (typeof target === 'number') window.scrollTo({ top: target, behavior: REDUCED ? 'auto' : 'smooth' });
  else target.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
}

// Nav buttons open the matching tab, then scroll to it.
$('#nav-links').addEventListener('click', (e) => {
  if (e.target.closest('[data-scrollto]')) { scrollToTarget(0); return; }
  const b = e.target.closest('[data-goto]');
  if (!b) return;
  selectTab(b.dataset.goto);
  scrollToTarget(tablist);
});

/* ========================================================= signal chain */

const chainList = $('#chain-list');
const scope = $('#scope');
const sctx = scope.getContext('2d');
const scopeStage = $('#scope-stage');
const scopeAmp = $('#scope-amp');

const AMPS = ['1–5 mV', '20–100 mV', '20–100 mV', '1–5 V', '1–5 V', '0–5 V'];

chainList.innerHTML = CHAIN.map((c, i) => `
  <li>
    <button class="chain-step" role="tab" aria-selected="${i === 0}" data-stage="${i}">
      <span class="chain-n">STAGE ${String(c.n).padStart(2, '0')}</span>
      <span class="chain-name">${c.name}</span>
      <span class="chain-spec">${c.spec} &nbsp;·&nbsp; ${c.part}</span>
      <p class="chain-detail">${c.detail}</p>
    </button>
  </li>`).join('');

let stage = 0;
let phase = 0;

function noise(x) {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}
function burst(x) {
  const a = Math.exp(-Math.pow((x - 0.3) * 7, 2));
  const b = Math.exp(-Math.pow((x - 0.72) * 5.5, 2));
  return Math.min(1, a + b * 0.85);
}

// The signal as it appears after stage `st`.
function sample(x, st, t) {
  const env = burst(x);
  const raw = (noise(x * 220 + t * 0.5) * 0.55 + noise(x * 640 + t) * 0.45) * env;
  const drift = Math.sin(x * 3.1 + t * 0.35) * 0.42;
  const hum = Math.sin(x * 78 + t * 2) * 0.09;

  switch (st) {
    case 0: return raw * 0.5 + drift + hum;   // amplified; drift and hum intact
    case 1: return raw * 0.62 + hum * 0.35;   // drift removed
    case 2: return raw * 0.95 + hum * 0.2;    // amplified hard
    case 3: return raw * 0.92;                // band-limited, hum gone
    case 4: return Math.abs(raw) * 0.95;      // rectified
    case 5: return env * 0.82;                // envelope
    default: return raw;
  }
}

// Trace colour walks the accent spectrum as the signal is conditioned: amber
// while it is raw analog, cyan by the time it is ready for the ADC.
// The scope face stays dark — an instrument reads that way and a trace needs a
// dark ground — so the trace runs bright, cooling stage by stage as the signal
// is cleaned up.
const TRACE = ['#FF9A4D', '#FFC65C', '#D6E64A', '#7FE07A', '#4FD6C8', '#5AA8FF'];

function drawScope(t) {
  const W = scope.width, H = scope.height;
  sctx.clearRect(0, 0, W, H);

  const rectified = stage === 4 || stage === 5;
  const base = rectified ? H - 26 : H / 2;
  const scale = rectified ? H - 52 : H / 2 - 22;
  const col = TRACE[stage];

  sctx.strokeStyle = '#5C6B8A';
  sctx.globalAlpha = 0.35;
  sctx.lineWidth = 1;
  sctx.beginPath();
  sctx.moveTo(0, base);
  sctx.lineTo(W, base);
  sctx.stroke();
  sctx.globalAlpha = 1;

  for (const pass of [{ w: 9, a: 0.13 }, { w: 4, a: 0.2 }, { w: 1.8, a: 1 }]) {
    sctx.beginPath();
    sctx.strokeStyle = col;
    sctx.globalAlpha = pass.a;
    sctx.lineWidth = pass.w;
    sctx.lineJoin = 'round';
    for (let px = 0; px <= W; px += 2) {
      const x = px / W;
      const y = base - sample(x, stage, t) * scale;
      px === 0 ? sctx.moveTo(px, y) : sctx.lineTo(px, y);
    }
    sctx.stroke();
  }
  sctx.globalAlpha = 1;
}

function selectStage(i) {
  stage = i;
  $$('.chain-step').forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
  scopeStage.textContent = `Stage ${i + 1} — ${CHAIN[i].name}`;
  scopeAmp.textContent = AMPS[i];
  scopeAmp.style.color = TRACE[i];
}

chainList.addEventListener('click', (e) => {
  const b = e.target.closest('.chain-step');
  if (b) selectStage(Number(b.dataset.stage));
});
chainList.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const next = (stage + (e.key === 'ArrowRight' ? 1 : -1) + CHAIN.length) % CHAIN.length;
  selectStage(next);
  $$('.chain-step')[next].focus();
});
selectStage(0);

(function scopeLoop() {
  if (onScreen(scope)) {
    if (!REDUCED) phase += 0.016;
    drawScope(phase);
  }
  requestAnimationFrame(scopeLoop);
})();

/* =============================================================== parts */

const viewer = $('#parts-viewer');
const mediaEl = $('#pv-media');
const creditEl = $('#pv-credit');
const filterEl = $('#parts-filter');
const listEl = $('#parts-list');
const detailEl = $('#part-detail');
const badgeEl = $('#part-badge');
const partsLayout = $('.parts-layout');

// Photographs ride inline in the single-file build; on the dev server they are
// plain files under public/photos.
const photoSrc = (src) => (window.__PHOTOS && window.__PHOTOS[src])
  || `${import.meta.env.BASE_URL}${src.replace(/^\//, '')}`;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function showMedia(p) {
  const ph = p.photo;
  const draw = SCHEMATICS[p.id];
  const panes = [];
  if (ph) {
    panes.push(`<div class="pv-pane pv-photo" data-fit="${ph.fit || 'contain'}">
      <span class="pv-kind">${esc(ph.kind || 'Photograph')}</span>
      <img src="${photoSrc(ph.src)}" alt="${esc(ph.alt)}" decoding="async"></div>`);
  }
  if (draw) {
    panes.push(`<div class="pv-pane pv-sch"><span class="pv-kind">Schematic</span>${draw()}</div>`);
  }
  mediaEl.dataset.count = String(panes.length);
  mediaEl.innerHTML = panes.join('');

  if (ph) {
    const lic = ph.license
      ? ` · <a href="${ph.licenseUrl}" target="_blank" rel="noopener">${ph.license}</a>${ph.changes ? `, ${ph.changes}` : ''}`
      : '';
    const src = ph.sourceUrl
      ? `, <a href="${ph.sourceUrl}" target="_blank" rel="noopener">${esc(ph.source || 'source')}</a>`
      : '';
    creditEl.innerHTML = `Photo: ${esc(ph.credit)}${src}${lic}`;
  } else {
    creditEl.textContent = '';
  }
  if (!REDUCED) {
    gsap.fromTo(mediaEl.children,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: 'power3.out' });
  }
}

let filter = 'all';
let selected = PARTS[0].id;

filterEl.innerHTML = [{ id: 'all', label: 'All', hex: '#0E1420' }, ...GROUPS]
  .map((g) => `<button type="button" data-group="${g.id}" style="--g-hue: ${g.hex}"
        aria-selected="${g.id === 'all'}">${g.label}</button>`)
  .join('');

function renderList() {
  const items = PARTS.filter((p) => filter === 'all' || p.group === filter);
  listEl.innerHTML = items.map((p) => `
    <li>
      <button class="part-btn" type="button" data-id="${p.id}"
              style="--p-hue: ${GROUP_HEX[p.group]}"
              aria-selected="${p.id === selected}">
        <span class="pn">${p.name}</span>
        <span class="pd">${p.designator}</span>
        <span class="ps">${p.subtitle}</span>
      </button>
    </li>`).join('');
  if (!items.some((p) => p.id === selected) && items.length) selectPart(items[0].id);
}

function selectPart(id) {
  selected = id;
  const p = PARTS.find((x) => x.id === id);
  if (!p) return;
  const hue = GROUP_HEX[p.group];

  $$('.part-btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.id === id)));

  // The subsystem hue drives the viewer glow, the badge, the heading and the note.
  partsLayout.style.setProperty('--p-hue', hue);
  viewer.style.setProperty('--p-hue', hue);
  showMedia(p);

  badgeEl.innerHTML = `<b>${p.designator}</b><span>${p.package}</span>`;

  detailEl.style.setProperty('--p-hue', hue);
  detailEl.innerHTML = `
    <h3>${p.headline}</h3>
    <p class="pdesc">${p.what}</p>
    <h4>Why it is here</h4>
    <p class="pwhy">${p.why}</p>
    <dl class="pspec">
      ${p.spec.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
      <div><dt>Qty</dt><dd>${p.qty}</dd></div>
    </dl>
    <p class="pnote">${p.note}</p>`;

  if (!REDUCED) {
    gsap.fromTo(detailEl.children,
      { opacity: 0, y: 10 },
      { opacity: 1, y: 0, duration: 0.4, stagger: 0.04, ease: 'power2.out' });
  }
}

filterEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  filter = b.dataset.group;
  $$('#parts-filter button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  renderList();
});

listEl.addEventListener('click', (e) => {
  const b = e.target.closest('.part-btn');
  if (b) selectPart(b.dataset.id);
});

renderList();
selectPart(selected);

/* =========================================================== decisions */

$('#decision-grid').innerHTML = DECISIONS
  .map((d) => `<article class="decision"><h3>${d.q}</h3><p>${d.a}</p></article>`)
  .join('');

/* ============================================================= reveals */
// Only content outside the tab panels — a panel that starts hidden would never
// fire its trigger and would stay at opacity 0 once opened.

if (!REDUCED) {
  $$('.asbuilt .sec-head, .gallery .shot, .method > div, .tablist').forEach((el) => {
    el.classList.add('reveal');
    gsap.to(el, {
      opacity: 1, y: 0, duration: 0.7, ease: 'power2.out',
      scrollTrigger: { trigger: el, start: 'top 90%', toggleActions: 'play none none reverse' },
    });
  });
}

/* ------------------------------------------------------------- sweeps */
// One scan across the top edge as a section arrives. Once each — a beam that
// loops is a screensaver, not a signal.
$$('.asbuilt, .tabs, .foot').forEach((el) => {
  el.classList.add('sweep');
  ScrollTrigger.create({
    trigger: el,
    start: 'top 88%',
    once: true,
    onEnter: () => el.setAttribute('data-swept', 'true'),
  });
});

requestAnimationFrame(loop);
ScrollTrigger.refresh();
