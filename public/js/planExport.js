// The HTML and PDF downloads on the Training page.
//
// HTML: one self-contained page that needs no server, internet or
// JavaScript. Everything is written into the page as it is built, and the
// diagrams move by SMIL animation baked into each SVG. That matters on an
// iPhone: a file opened from Mail, Files or WhatsApp shows in Quick Look,
// which runs no scripts, so a page that drew itself with JavaScript came up
// blank there. Tapping a diagram jumps to that drill's card further down.
//
// PDF: the same page with still diagrams and, for each drill, a numbered
// strip of key moments, printed to PDF by the server (POST /training/pdf).
// A PDF can't play animation on a phone, so the strip shows the movement.

import { createDiagram, bakeAnimation, keyMoments } from './drillDiagram.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function dataUrl(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve('');
      r.readAsDataURL(blob);
    });
  } catch { return ''; }
}

function saveBlob(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function diagramSvg(drill, { moving, className = '', at = 0 }) {
  const diag = createDiagram(drill, { className });
  if (moving) bakeAnimation(diag);
  else diag.render(at);
  // Size comes from the page's CSS; width/height stop old browsers drawing it tiny.
  diag.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return diag.svg.outerHTML;
}

// `data`: { title, meta: [..], goals, total, length, kit: [..],
//           items: [{ time, end, minutes, colour, icon, label, notes, drillId }],
//           drills: { id: drill }, focusColours: { focus: colour } }
export function buildPlanHtml(data, { pdf = false, crest = '', green = '#1C7732', dark = '#0E3F1A' } = {}) {
  const moving = !pdf;
  const tag = (f) => {
    const c = data.focusColours[f] || '#495057';
    return `<span class="tag" style="color:${c};background:${c}1f">${esc(f)}</span>`;
  };
  const tags = (focus) => (focus || []).length ? `<div class="tags">${focus.map(tag).join('')}</div>` : '';

  const scale = Math.max(data.total, data.length || 0, 1);
  let left = 0;
  const timeline = data.items.map(it => {
    const s = `<span style="left:${(left / scale) * 100}%;width:${(it.minutes / scale) * 100}%;background:${it.colour}"></span>`;
    left += it.minutes;
    return s;
  }).join('') + (data.length ? `<i style="left:${(data.length / scale) * 100}%"></i>` : '');

  const rows = [];
  const cards = [];
  data.items.forEach((it, i) => {
    const drill = it.drillId ? data.drills[it.drillId] : null;
    const card = `drill-${i + 1}`;
    rows.push(`<li class="item${drill ? ' has-drill' : ''}" style="border-left-color:${it.colour}">
      <div class="time"><strong>${esc(it.time)}</strong><span>${it.minutes} min</span></div>
      ${drill
        ? `<a class="thumb" href="#${card}" title="Show full size">${diagramSvg(drill, { moving })}</a>`
        : `<div class="thumb"><span class="icon">${it.icon}</span></div>`}
      <div class="body">
        <h2>${drill ? `<a href="#${card}">${esc(it.label)}</a>` : esc(it.label)}</h2>
        ${drill ? `${tags(drill.focus)}<p class="sum">${esc(drill.summary)}</p>` : ''}
        ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
        ${drill ? `<p class="more"><a href="#${card}">${pdf ? 'See the drill card below' : 'Full-size diagram and coaching points'} &rsaquo;</a></p>` : ''}
      </div>
    </li>`);
    if (!drill) return;
    const steps = pdf ? keyMoments(drill) : [];
    const head = `<header class="card-head" style="border-left-color:${it.colour}">
        <span class="card-time">${esc(it.time)}–${esc(it.end)} · ${it.minutes} min</span>
        <h2>${esc(drill.name)}</h2>
        ${tags(drill.focus)}
      </header>`;
    const big = `<div class="card-diagram">${diagramSvg(drill, { moving, className: 'large' })}</div>`;
    // In the PDF the diagram sits in a fixed box at the top of its page: the
    // server lays the animation frames exactly over it (see PDF_FRAME).
    cards.push(`<article class="card" id="${card}">
      ${pdf ? `${big}<p class="anim-note">&#9654; This diagram moves when the PDF is opened in Adobe Acrobat or Adobe Reader. Click it to pause or play.</p>${head}` : `${head}${big}`}
      ${steps.length > 1 ? `<div class="steps">${steps.map((t, n) => `<figure><div>${diagramSvg(drill, { moving: false, at: t })}</div><figcaption>${n + 1}</figcaption></figure>`).join('')}</div>
      <p class="steps-note">Step by step: the dashed lines are runs, the dotted white lines are passes.</p>` : ''}
      <p class="summary">${esc(drill.summary)}</p>
      <dl class="facts">
        <dt>Players</dt><dd>${esc(drill.players)}</dd>
        <dt>Kit</dt><dd>${esc(drill.equipment)}</dd>
      </dl>
      ${(drill.points || []).length ? `<h3>Coaching points</h3><ul>${drill.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${(drill.progressions || []).length ? `<h3>Make it harder</h3><ul>${drill.progressions.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${it.notes ? `<p class="block-notes"><strong>Coach's notes:</strong> ${esc(it.notes)}</p>` : ''}
      ${pdf ? '' : '<p class="back"><a href="#top">&uarr; Back to the session plan</a></p>'}
    </article>`);
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="format-detection" content="telephone=no">
<title>${esc(data.title)}</title>
${crest && !pdf ? `<link rel="icon" href="${crest}">` : ''}
<style>${PAGE_CSS.replace('__GREEN__', green).replace('__DARK__', dark)}${pdf ? PDF_CSS : ''}</style>
</head>
<body id="top">
<header class="head">
  ${crest ? `<img src="${crest}" alt="">` : ''}
  <div>
    <h1>${esc(data.title)}</h1>
    <p>${data.meta.map(esc).join(' · ')}</p>
    ${data.goals ? `<p class="goals">${esc(data.goals)}</p>` : ''}
  </div>
</header>
<main>
  <div class="timeline" aria-hidden="true">${timeline}</div>
  ${cards.length && !pdf ? '<p class="hint">Tap a diagram to see the drill full size with its coaching points.</p>' : ''}
  <ol class="items">${rows.join('')}</ol>
  ${data.kit.length ? `<p class="kit"><strong>Kit for this session:</strong> ${data.kit.map(esc).join(' · ')}</p>` : ''}
  ${cards.length ? `<section class="cards"><h2 class="cards-title">Drill cards</h2>${cards.join('')}</section>` : ''}
</main>
</body>
</html>`;
}

// The size of the PDF's diagram box, in mm. The frames page uses the same.
export const PDF_FRAME = { width: 190, height: 72, margin: 10, fps: 8, maxFrames: 120 };

// The animation for the PDF, one picture to a page, cards in order. For each
// drill: first its background (grass, lines, cones, run trails) once, then
// each frame with only the players and the ball on a see-through page, so
// the PDF stays small. Returns the page and which cards it is for.
function backgroundSvg(drill) {
  const diag = createDiagram(drill, { className: 'large' });
  for (const n of [...Object.values(diag.nodes), diag.ball]) n.remove();
  return diag.svg.outerHTML;
}
function movingSvg(drill, at) {
  const diag = createDiagram(drill, { className: 'large' });
  diag.render(at);
  const keep = new Set([...Object.values(diag.nodes), diag.ball]);
  for (const child of [...diag.svg.children]) if (!keep.has(child) && child.tagName !== 'defs') child.remove();
  return diag.svg.outerHTML;
}

export function buildPdfFrames(data) {
  const pages = [];
  const anims = [];
  data.items.forEach((it, i) => {
    const drill = it.drillId ? data.drills[it.drillId] : null;
    if (!drill) return;
    const { duration } = createDiagram(drill);
    const n = Math.max(2, Math.min(PDF_FRAME.maxFrames, Math.round(duration * PDF_FRAME.fps)));
    anims.push({ id: `drill-${i + 1}`, frames: n, ms: Math.round((duration * 1000) / n) });
    pages.push(`<div class="f bg">${backgroundSvg(drill)}</div>`);
    for (let f = 0; f < n; f++) pages.push(`<div class="f">${movingSvg(drill, (f * duration) / n)}</div>`);
  });
  const { width, height } = PDF_FRAME;
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
@page { size: ${width}mm ${height}mm; margin: 0; }
html, body { margin: 0; padding: 0; background: transparent; }
.f { width: ${width}mm; height: ${height}mm; overflow: hidden; break-after: page; page-break-after: always; }
.f.bg { background: #4f9a56; }
.f svg { width: 100%; height: 100%; display: block; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>${pages.join('')}</body></html>`;
  return { html, anims };
}

async function pageOptions() {
  const css = getComputedStyle(document.documentElement);
  return {
    crest: await dataUrl('/brand/crest'),
    green: css.getPropertyValue('--club-green').trim() || '#1C7732',
    dark: css.getPropertyValue('--club-green-dark').trim() || '#0E3F1A',
  };
}

export async function exportPlanHtml(data, fileName) {
  const html = buildPlanHtml(data, await pageOptions());
  saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
}

export async function exportPlanPdf(data, fileName) {
  const html = buildPlanHtml(data, { ...(await pageOptions()), pdf: true });
  const frames = buildPdfFrames(data);
  // Not application/json: the app-wide JSON parser caps bodies at 512 kB.
  const res = await fetch('/training/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-training-pdf' },
    body: JSON.stringify({ html, frames: frames.html, anims: frames.anims, frame: PDF_FRAME }),
  });
  if (!res.ok) {
    let msg = `the server said ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  saveBlob(await res.blob(), fileName);
}

// Kept to things every phone browser of the last several years handles:
// no color-mix, no :has, no JavaScript.
const PAGE_CSS = `
:root { --green: __GREEN__; --dark: __DARK__; --muted: #5c6b63; --border: #dde3de; }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; scroll-behavior: smooth; }
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f5f7f4; color: #16221c; line-height: 1.4; }
a { color: inherit; }
.head { display: flex; align-items: center; background: #1C7732; background: var(--green); color: #fff; padding: 14px 16px; }
.head img { width: 52px; height: 52px; object-fit: contain; background: #fff; border-radius: 8px; padding: 3px; margin-right: 14px; flex: none; }
.head h1 { margin: 0; font-size: 22px; }
.head p { margin: 2px 0 0; opacity: 0.92; font-size: 14px; }
.head .goals { font-style: italic; }
main { max-width: 900px; margin: 0 auto; padding: 14px 16px 30px; }
.timeline { position: relative; height: 12px; border-radius: 6px; background: #e6ebe7; overflow: hidden; margin: 4px 0 8px; }
.timeline span { position: absolute; top: 0; bottom: 0; border-right: 2px solid #fff; }
.timeline i { position: absolute; top: 0; bottom: 0; width: 2px; background: #16221c; }
.hint { color: var(--muted); font-size: 13px; margin: 0 0 10px; }
.items { list-style: none; margin: 0; padding: 0; }
.item { display: -webkit-box; display: flex; align-items: flex-start; background: #fff; border: 1px solid var(--border); border-left: 5px solid #868e96; border-radius: 10px; padding: 10px; margin-bottom: 10px; }
.time { width: 56px; flex: none; margin-right: 12px; }
.time strong { display: block; font-size: 17px; color: var(--dark); font-variant-numeric: tabular-nums; }
.time span { display: block; font-size: 12px; color: var(--muted); }
.thumb { display: block; width: 150px; height: 100px; flex: none; margin-right: 12px; border-radius: 8px; overflow: hidden; background: #eef1ee; text-align: center; }
.has-drill .thumb { background: #4f9a56; }
.thumb svg { width: 100%; height: 100%; display: block; }
.icon { font-size: 34px; line-height: 100px; }
.body { flex: 1; min-width: 0; }
.body h2 { margin: 0 0 4px; font-size: 16px; color: var(--dark); }
.body h2 a { text-decoration: none; }
.body p { margin: 4px 0 0; font-size: 14px; }
.sum { color: var(--muted); }
.notes { font-weight: 600; }
.more a { color: var(--green); font-weight: 600; font-size: 13px; }
.tags { margin: 2px 0; }
.tag { display: inline-block; margin: 0 4px 3px 0; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; border-radius: 4px; padding: 1px 6px; }
.kit { font-size: 14px; border-top: 1px solid var(--border); padding-top: 10px; }
.cards-title { font-size: 18px; color: var(--dark); margin: 26px 0 10px; }
.card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; margin-bottom: 16px; }
.card-head { border-left: 5px solid #868e96; padding-left: 10px; margin-bottom: 10px; }
.card-head h2 { margin: 0 0 4px; font-size: 19px; color: var(--dark); }
.card-time { font-size: 13px; color: var(--muted); font-weight: 600; }
.card-diagram { background: #4f9a56; border-radius: 10px; overflow: hidden; }
.card-diagram svg { width: 100%; height: auto; max-height: 70vh; display: block; }
.steps { display: flex; margin: 8px -4px 0; }
.steps figure { flex: 1; margin: 0 4px; text-align: center; }
.steps figure div { background: #4f9a56; border-radius: 6px; overflow: hidden; }
.steps svg { width: 100%; height: auto; display: block; }
.steps figcaption { font-size: 12px; font-weight: 700; color: var(--dark); margin-top: 2px; }
.steps-note { font-size: 12px; color: var(--muted); margin: 4px 0 0; }
.summary { font-size: 15px; }
.card h3 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--green); margin: 14px 0 4px; }
.card ul { margin: 0; padding-left: 20px; font-size: 14px; }
.card li { margin-bottom: 4px; }
.facts { margin: 8px 0 0; font-size: 14px; overflow: hidden; }
.facts dt { float: left; clear: left; width: 70px; color: var(--muted); font-weight: 600; }
.facts dd { margin: 0 0 4px 70px; }
.block-notes { background: #f1f8f3; border-radius: 8px; padding: 8px 10px; font-size: 14px; }
.back { margin: 14px 0 0; font-size: 14px; }
.back a { color: var(--green); font-weight: 600; }
@media (max-width: 600px) {
  .item { flex-wrap: wrap; }
  .time { width: 50px; }
  .body { width: calc(100% - 62px); }
  .thumb { -webkit-box-ordinal-group: 3; order: 2; width: 100%; height: 190px; margin: 10px 0 0; }
  .item:not(.has-drill) .thumb { display: none; }
  .head h1 { font-size: 19px; }
  main { padding: 12px 10px 24px; }
  .card { padding: 12px; }
}
@media print {
  body { background: #fff; }
  .hint, .back { display: none; }
  .item, .card { break-inside: avoid; page-break-inside: avoid; }
}
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

// The PDF: A4, the plan first, then one drill card to a page. The overview
// leaves out each drill's description, which is on its card. Each card starts
// at the top of its page with the diagram, 190 x 72 mm (PDF_FRAME).
const PDF_CSS = `
@page { size: A4; margin: 10mm; }
body { background: #fff; }
main { max-width: none; padding: 10px 0 0; }
.item { padding: 8px; margin-bottom: 8px; }
.items .sum { display: none; }
.cards-title { display: none; }
.card { break-before: page; page-break-before: always; break-inside: avoid; page-break-inside: avoid; border: 0; padding: 0; margin: 0; }
.card-head { margin-bottom: 6px; }
.card-diagram { border-radius: 0; width: 190mm; height: 72mm; }
.card-diagram svg { width: 190mm; height: 72mm; max-height: none; }
.anim-note { font-size: 11px; color: var(--muted); margin: 3px 0 8px; }
.steps svg { height: 26mm; }
.summary, .card ul, .facts, .block-notes { font-size: 12.5px; line-height: 1.35; }
.summary { margin: 6px 0; }
.card h3 { margin-top: 8px; }
.card li { margin-bottom: 2px; }
`;
