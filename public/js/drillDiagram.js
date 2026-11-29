// Draws a drill's diagram (see drills.js for the format) as an SVG and plays
// it on a loop. One requestAnimationFrame loop drives every diagram on the
// page, and only those on screen are redrawn. Faint run and pass lines stay
// drawn under the moving players, so a still frame (print, reduced motion)
// still shows what the drill does.

const NS = 'http://www.w3.org/2000/svg';
const COLOURS = { A: '#1f5fd1', D: '#d6336c', C: '#f2c200' };
const LABEL = { A: '#fff', D: '#fff', C: '#222' };
const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let uid = 0;
const el = (name, attrs = {}, parent) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
const lerp = (a, b, e) => [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];

// Fill in the carried-forward positions and ball so every frame is complete.
function resolveFrames(diagram) {
  let p = {};
  let b = null;
  return diagram.frames.map(f => {
    p = { ...p, ...(f.p || {}) };
    if ('b' in f) b = f.b;
    return { t: f.t, p, b, air: !!f.air };
  });
}

export function createDiagram(drill, { className = '' } = {}) {
  const d = drill.diagram;
  const frames = resolveFrames(d);
  const duration = frames[frames.length - 1].t + 0.4;
  const size = Math.max(d.w, d.h);
  const r = size * 0.04;
  const pad = r * 1.6;
  const line = size * 0.006;
  const id = `dg${++uid}`;

  const svg = el('svg', {
    viewBox: `${-pad} ${-pad} ${d.w + pad * 2} ${d.h + pad * 2}`,
    class: `drill-diagram ${className}`.trim(),
    role: 'img',
    'aria-label': `Diagram: ${drill.name}`,
  });
  const defs = el('defs', {}, svg);
  for (const [team, colour] of Object.entries({ ...COLOURS, B: '#fff' })) {
    const m = el('marker', { id: `${id}-${team}`, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' }, defs);
    el('path', { d: 'M0,0 L10,5 L0,10 z', fill: colour }, m);
  }

  // Grass, mown stripes, the grid's outline and any marked lines.
  el('rect', { x: -pad, y: -pad, width: d.w + pad * 2, height: d.h + pad * 2, fill: '#4f9a56', rx: r }, svg);
  for (let y = 0; y < d.h; y += 4) el('rect', { x: -pad, y, width: d.w + pad * 2, height: Math.min(2, d.h - y), fill: '#fff', opacity: 0.05 }, svg);
  el('rect', { x: 0, y: 0, width: d.w, height: d.h, fill: 'none', stroke: '#fff', 'stroke-width': line, opacity: 0.55 }, svg);
  for (const [x1, y1, x2, y2] of d.lines || []) el('line', { x1, y1, x2, y2, stroke: '#fff', 'stroke-width': line * 1.6, opacity: 0.9 }, svg);

  // Paths each player runs (only where they actually move) and the passes.
  const trails = el('g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
  for (const a of d.actors) {
    const pts = [];
    for (const f of frames) {
      const pt = f.p[a.id];
      const last = pts[pts.length - 1];
      if (pt && (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.05)) pts.push(pt);
    }
    if (pts.length < 2) continue;
    // A drill that returns to its start draws only the outward run.
    const back = pts.findIndex((pt, i) => i > 0 && Math.hypot(pt[0] - pts[0][0], pt[1] - pts[0][1]) < 0.3);
    const run = back > 0 ? pts.slice(0, back) : pts;
    if (run.length < 2) continue;
    el('polyline', {
      points: run.map(p => p.join(',')).join(' '), stroke: COLOURS[a.team], 'stroke-width': line * 1.8,
      'stroke-dasharray': `${line * 5} ${line * 3}`, opacity: 0.6, 'marker-end': `url(#${id}-${a.team})`,
    }, trails);
  }
  const at = (f, who) => (typeof who === 'string' ? f.p[who] : who);
  const near = (p, q) => p && q && Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (!a.b || !b.b || a.b === b.b) continue;
    const from = at(a, a.b);
    const to = at(b, b.b);
    if (!from || !to || Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.5) continue;
    // The last frame jogging everyone back to the start isn't a pass.
    const reset = i === frames.length - 1 && b.b === frames[0].b && near(to, at(frames[0], frames[0].b));
    if (reset) continue;
    el('line', {
      x1: from[0], y1: from[1], x2: to[0], y2: to[1], stroke: '#fff', 'stroke-width': line * 1.4,
      'stroke-dasharray': `${line * 1.5} ${line * 2.5}`, opacity: 0.75, 'marker-end': `url(#${id}-B)`,
    }, trails);
  }

  for (const [x, y] of d.cones || []) {
    const s = r * 0.55;
    el('path', { d: `M${x},${y - s} L${x + s * 0.9},${y + s * 0.6} L${x - s * 0.9},${y + s * 0.6} z`, fill: '#ff7a1a', stroke: '#b34700', 'stroke-width': line * 0.6 }, svg);
  }

  const nodes = {};
  for (const a of d.actors) {
    const g = el('g', {}, svg);
    el('circle', { r, fill: COLOURS[a.team], stroke: '#fff', 'stroke-width': line * 1.4 }, g);
    if (a.label) {
      const t = el('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: LABEL[a.team], 'font-size': r * (a.label.length > 1 ? 0.95 : 1.15), 'font-weight': 700, 'font-family': 'system-ui, sans-serif' }, g);
      t.textContent = a.label;
    }
    nodes[a.id] = g;
  }
  const ball = el('ellipse', { rx: r * 0.52, ry: r * 0.36, fill: '#fff', stroke: '#6b4423', 'stroke-width': line * 0.9 }, svg);
  const ballOffset = [r * 0.75, -r * 0.6];

  function render(time) {
    const t = Math.max(0, Math.min(time, frames[frames.length - 1].t));
    let k = 0;
    while (k < frames.length - 2 && t > frames[k + 1].t) k++;
    const f0 = frames[k];
    const f1 = frames[Math.min(k + 1, frames.length - 1)];
    const span = f1.t - f0.t;
    const e = span > 0 ? Math.max(0, Math.min(1, (t - f0.t) / span)) : 1;
    const pos = {};
    for (const a of d.actors) {
      const p0 = f0.p[a.id];
      const p1 = f1.p[a.id] || p0;
      if (!p0) { nodes[a.id].style.display = 'none'; continue; }
      pos[a.id] = lerp(p0, p1, e);
      nodes[a.id].setAttribute('transform', `translate(${pos[a.id][0]} ${pos[a.id][1]})`);
    }
    const spot = (who) => (typeof who === 'string'
      ? (pos[who] ? [pos[who][0] + ballOffset[0], pos[who][1] + ballOffset[1]] : null)
      : who);
    let bp = null;
    let scale = 1;
    if (f0.b && f1.b && f0.b === f1.b) bp = spot(f0.b);
    else if (f0.b && f1.b) {
      const a = spot(f0.b);
      const b = spot(f1.b);
      bp = a && b ? lerp(a, b, e) : (b || a);
      if (f1.air) scale = 1 + 0.9 * Math.sin(Math.PI * e);
    } else bp = spot(f1.b || f0.b);
    if (!bp) { ball.style.display = 'none'; return; }
    ball.style.display = '';
    ball.setAttribute('transform', `translate(${bp[0]} ${bp[1]}) scale(${scale}) rotate(-25)`);
  }

  render(0);
  return { svg, duration, render };
}

// ── The shared animation loop ──────────────────────────────────────────────
const live = new Map();   // svg → { diag, visible, offset }
let raf = 0;
let paused = false;
const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const en of entries) {
    const s = live.get(en.target);
    if (s) s.visible = en.isIntersecting;
  }
  kick();
}) : null;

function tick(now) {
  raf = 0;
  if (paused) return;
  let any = false;
  for (const [svg, s] of live) {
    if (!svg.isConnected) { live.delete(svg); io?.unobserve(svg); continue; }
    if (!s.visible) continue;
    any = true;
    s.diag.render(((now / 1000) + s.offset) % s.diag.duration);
  }
  if (any) raf = requestAnimationFrame(tick);
}
function kick() { if (!raf && !paused && !reduceMotion) raf = requestAnimationFrame(tick); }

export function animate(diag) {
  if (reduceMotion) return diag;
  live.set(diag.svg, { diag, visible: !io, offset: 0 });
  io?.observe(diag.svg);
  kick();
  return diag;
}

// Freeze every diagram on its first frame (printing), then carry on.
export function freezeAll(on) {
  paused = on;
  if (on) {
    for (const [, s] of live) s.diag.render(0);
  } else kick();
}

// Restart a diagram from the beginning (opening the detail view).
export function restart(diag) {
  const s = live.get(diag.svg);
  if (s) s.offset = diag.duration - ((performance.now() / 1000) % diag.duration);
}
