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
  // The ball: an outer group moves it, an inner one swells it in the air.
  const ball = el('g', {}, svg);
  const ballSize = el('g', {}, ball);
  el('ellipse', { rx: r * 0.52, ry: r * 0.36, fill: '#fff', stroke: '#6b4423', 'stroke-width': line * 0.9, transform: 'rotate(-25)' }, ballSize);
  const ballOffset = [r * 0.75, -r * 0.6];

  // Where everyone and the ball are at `time` seconds into the loop.
  function stateAt(time) {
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
      pos[a.id] = p0 ? lerp(p0, p1, e) : null;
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
    return { pos, ball: bp, scale };
  }

  function render(time) {
    const s = stateAt(time);
    for (const a of d.actors) {
      const p = s.pos[a.id];
      nodes[a.id].style.display = p ? '' : 'none';
      if (p) nodes[a.id].setAttribute('transform', `translate(${p[0]} ${p[1]})`);
    }
    ball.style.display = s.ball ? '' : 'none';
    if (!s.ball) return;
    ball.setAttribute('transform', `translate(${s.ball[0]} ${s.ball[1]})`);
    ballSize.setAttribute('transform', `scale(${s.scale})`);
  }

  render(0);
  return { svg, duration, render, stateAt, nodes, ball, ballSize, times: frames.map(f => f.t) };
}

// ── Diagrams that move without JavaScript ──────────────────────────────────
// For downloaded plans: the movement is written into the SVG itself as SMIL
// <animate> elements, so it plays wherever the file is opened, including an
// iPhone's Quick Look preview (Mail, Files, WhatsApp), which runs no scripts.
// The still image under the animation is the first frame, trails included.
const round = (n) => Math.round(n * 100) / 100;

export function bakeAnimation(diag) {
  const { duration: exact, stateAt, nodes, ball, ballSize, times } = diag;
  // Everything rounded to 1/100 s, so 5.4 + 0.4 can't give two end points.
  const duration = round(exact);
  const at = new Set(times.map(round));
  for (let i = 0; i * 0.1 < duration; i++) at.add(round(i * 0.1));
  at.add(duration);
  const ts = [...at].filter(t => t >= 0 && t <= duration).sort((a, b) => a - b);
  const keyTimes = ts.map(t => (t / duration).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')).join(';');
  // keyTimes must climb strictly; rounding can make two the same.
  const kt = keyTimes.split(';');
  if (new Set(kt).size !== kt.length) return diag;
  const states = ts.map(t => stateAt(t));
  const dur = `${duration}s`;
  const add = (parent, name, attrs) => el(name, { dur, repeatCount: 'indefinite', keyTimes, ...attrs }, parent);

  const track = (target, pick, sizeOf) => {
    let last = null;
    const shown = [];
    const vals = states.map(s => {
      const v = pick(s);
      shown.push(v ? 'visible' : 'hidden');
      if (v) last = v;
      return v || last;
    });
    const first = vals.find(Boolean);
    if (!first) return;
    const filled = vals.map(v => v || first);
    if (filled.some(v => v.join() !== filled[0].join())) {
      add(target, 'animateTransform', { attributeName: 'transform', type: sizeOf ? 'scale' : 'translate', values: filled.map(v => v.map(round).join(' ')).join(';') });
    }
    if (shown.some(v => v !== shown[0])) {
      add(target, 'animate', { attributeName: 'visibility', calcMode: 'discrete', values: shown.join(';') });
    }
    target.style.display = '';
    target.setAttribute('visibility', shown[0]);
  };
  for (const [id, node] of Object.entries(nodes)) track(node, s => s.pos[id], false);
  track(ball, s => s.ball, false);
  track(ballSize, s => (s.ball ? [s.scale, s.scale] : null), true);
  return diag;
}

// A few still moments from a drill (for print and PDF), each as its own
// diagram: the first frame and up to three more, spread through the run.
export function keyMoments(drill, count = 4) {
  const probe = createDiagram(drill);
  let ts = [...new Set(probe.times)];
  if (ts.length > 2) ts = ts.slice(0, -1);   // the last frame is usually the jog back
  if (ts.length <= count) return ts;
  return Array.from({ length: count }, (_, i) => ts[Math.round((i * (ts.length - 1)) / (count - 1))]);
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
