// "Download" on the Training page: saves the session as one self-contained
// HTML file. It needs no server or internet, so it opens from an email or
// on a phone at the pitch. Each block shows a small looping diagram, and
// tapping one opens the big version with the drill's details.
//
// The file carries its own copy of the diagram code (drillDiagram.js, with
// its exports removed) and only the drills the session uses.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Safe to drop inside a <script> element.
const scriptSafe = (s) => String(s).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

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

// `data`: { title, meta: [..], goals, total, length, kit: [..],
//           items: [{ time, end, minutes, colour, icon, label, notes, drillId }],
//           drills: { id: drill }, focusColours: { focus: colour } }
export async function exportPlanHtml(data, fileName) {
  const [diagramSrc, crest] = await Promise.all([
    fetch('/js/drillDiagram.js').then(r => r.text()),
    dataUrl('/brand/crest'),
  ]);
  const css = getComputedStyle(document.documentElement);
  const green = css.getPropertyValue('--club-green').trim() || '#1C7732';
  const dark = css.getPropertyValue('--club-green-dark').trim() || '#0E3F1A';
  const diagramCode = diagramSrc.replace(/^export\s+/gm, '');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(data.title)}</title>
${crest ? `<link rel="icon" href="${crest}">` : ''}
<style>${PAGE_CSS.replace('__GREEN__', green).replace('__DARK__', dark)}</style>
</head>
<body>
<header class="head">
  ${crest ? `<img src="${crest}" alt="">` : ''}
  <div>
    <h1>${esc(data.title)}</h1>
    <p>${data.meta.map(esc).join(' · ')}</p>
    ${data.goals ? `<p class="goals">${esc(data.goals)}</p>` : ''}
  </div>
</header>
<main>
  <div class="timeline" aria-hidden="true"></div>
  <p class="hint">Tap a diagram to see the drill full size.</p>
  <ol class="items"></ol>
  ${data.kit.length ? `<p class="kit"><strong>Kit for this session:</strong> ${data.kit.map(esc).join(' · ')}</p>` : ''}
</main>
<dialog class="dlg">
  <form method="dialog" class="dlg-inner">
    <div class="dlg-diagram"></div>
    <div class="dlg-body">
      <h2></h2>
      <div class="tags"></div>
      <p class="summary"></p>
      <dl class="facts"></dl>
      <h3>Coaching points</h3>
      <ul class="points"></ul>
      <div class="prog"><h3>Make it harder</h3><ul></ul></div>
      <p class="block-notes"></p>
      <button class="close">Close</button>
    </div>
  </form>
</dialog>
<script id="plan-data" type="application/json">${scriptSafe(JSON.stringify(data))}</script>
<script>
${scriptSafe(diagramCode)}
(${scriptSafe(standalonePage.toString())})(JSON.parse(document.getElementById('plan-data').textContent));
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Runs inside the downloaded file. Uses createDiagram / animate / restart
// from the inlined diagram code. Keep it self-contained: no imports.
function standalonePage(DATA) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tags = (focus) => (focus || []).map(f => `<span class="tag" style="--tag:${DATA.focusColours[f] || '#495057'}">${esc(f)}</span>`).join('');

  const scale = Math.max(DATA.total, DATA.length || 0, 1);
  let left = 0;
  document.querySelector('.timeline').innerHTML = DATA.items.map(it => {
    const s = `<span style="left:${(left / scale) * 100}%;width:${(it.minutes / scale) * 100}%;background:${it.colour}"></span>`;
    left += it.minutes;
    return s;
  }).join('') + (DATA.length ? `<i style="left:${(DATA.length / scale) * 100}%"></i>` : '');

  const list = document.querySelector('.items');
  DATA.items.forEach((it) => {
    const drill = it.drillId ? DATA.drills[it.drillId] : null;
    const li = document.createElement('li');
    li.className = `item${drill ? ' has-drill' : ''}`;
    li.style.setProperty('--item', it.colour);
    li.innerHTML = `
      <div class="time"><strong>${esc(it.time)}</strong><span>${it.minutes} min</span></div>
      <div class="thumb">${drill ? '' : `<span class="icon">${it.icon}</span>`}</div>
      <div class="body">
        <h2>${esc(it.label)}</h2>
        ${drill ? `<div class="tags">${tags(drill.focus)}</div><p class="sum">${esc(drill.summary)}</p>` : ''}
        ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
      </div>`;
    if (drill) {
      const diag = animate(createDiagram(drill));
      const thumb = li.querySelector('.thumb');
      thumb.appendChild(diag.svg);
      thumb.setAttribute('role', 'button');
      thumb.tabIndex = 0;
      thumb.title = 'Show full size';
      const open = () => openDrill(drill, it);
      thumb.addEventListener('click', open);
      thumb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      li.querySelector('h2').addEventListener('click', open);
    }
    list.appendChild(li);
  });

  const dlg = document.querySelector('.dlg');
  function openDrill(d, it) {
    const box = dlg.querySelector('.dlg-diagram');
    box.innerHTML = '';
    const diag = animate(createDiagram(d, { className: 'large' }));
    box.appendChild(diag.svg);
    restart(diag);
    dlg.querySelector('h2').textContent = d.name;
    dlg.querySelector('.tags').innerHTML = tags(d.focus);
    dlg.querySelector('.summary').textContent = d.summary;
    dlg.querySelector('.facts').innerHTML = [['Time', `${it.minutes} min (${it.time}–${it.end})`], ['Players', d.players], ['Kit', d.equipment]]
      .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
    dlg.querySelector('.points').innerHTML = (d.points || []).map(p => `<li>${esc(p)}</li>`).join('');
    const prog = dlg.querySelector('.prog');
    prog.hidden = !(d.progressions || []).length;
    prog.querySelector('ul').innerHTML = (d.progressions || []).map(p => `<li>${esc(p)}</li>`).join('');
    const notes = dlg.querySelector('.block-notes');
    notes.hidden = !it.notes;
    notes.innerHTML = it.notes ? `<strong>Coach's notes:</strong> ${esc(it.notes)}` : '';
    dlg.showModal();
    // showModal focuses the Close button, which can scroll a tall pop-up on a
    // phone past the diagram. Start at the top instead.
    dlg.scrollTop = 0;
  }
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  window.addEventListener('beforeprint', () => freezeAll(true));
  window.addEventListener('afterprint', () => freezeAll(false));
}

const PAGE_CSS = `
:root { --green: __GREEN__; --dark: __DARK__; --muted: #5c6b63; --border: #dde3de; }
* { box-sizing: border-box; }
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; background: #f5f7f4; color: #16221c; line-height: 1.4; }
.head { display: flex; gap: 14px; align-items: center; background: var(--green); color: #fff; padding: 14px 16px; }
.head img { width: 52px; height: 52px; object-fit: contain; background: #fff; border-radius: 8px; padding: 3px; }
.head h1 { margin: 0; font-size: 22px; }
.head p { margin: 2px 0 0; opacity: 0.92; font-size: 14px; }
.head .goals { font-style: italic; }
main { max-width: 900px; margin: 0 auto; padding: 14px 16px 30px; }
.timeline { position: relative; height: 12px; border-radius: 6px; background: #e6ebe7; overflow: hidden; margin: 4px 0 8px; }
.timeline span { position: absolute; top: 0; bottom: 0; border-right: 2px solid #fff; }
.timeline i { position: absolute; top: 0; bottom: 0; width: 2px; background: #16221c; }
.hint { color: var(--muted); font-size: 13px; margin: 0 0 10px; }
.items { list-style: none; margin: 0; padding: 0; }
.item { display: grid; grid-template-columns: 56px 150px minmax(0, 1fr); gap: 12px; align-items: start; background: #fff; border: 1px solid var(--border); border-left: 5px solid var(--item); border-radius: 10px; padding: 10px; margin-bottom: 10px; }
.time { display: flex; flex-direction: column; font-variant-numeric: tabular-nums; }
.time strong { font-size: 17px; color: var(--dark); }
.time span { font-size: 12px; color: var(--muted); }
.thumb { width: 150px; height: 100px; border-radius: 8px; overflow: hidden; background: #eef1ee; display: flex; align-items: center; justify-content: center; }
.has-drill .thumb { background: #4f9a56; cursor: zoom-in; }
.thumb:focus-visible { outline: 3px solid var(--green); outline-offset: 2px; }
.thumb .drill-diagram { width: 100%; height: 100%; display: block; }
.icon { font-size: 34px; }
.body h2 { margin: 0 0 4px; font-size: 16px; color: var(--dark); }
.has-drill .body h2 { cursor: pointer; }
.body p { margin: 4px 0 0; font-size: 14px; }
.sum { color: var(--muted); }
.notes { font-weight: 600; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; }
.tag { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--tag); background: color-mix(in srgb, var(--tag) 12%, #fff); border-radius: 4px; padding: 1px 6px; }
.kit { font-size: 14px; border-top: 1px solid var(--border); padding-top: 10px; }
@media (max-width: 600px) {
  .item { grid-template-columns: 50px minmax(0, 1fr); }
  .thumb { grid-column: 1 / -1; grid-row: 2; width: 100%; height: 180px; }
  .item:not(.has-drill) .thumb { display: none; }
  .head h1 { font-size: 19px; }
}
.dlg { border: 0; border-radius: 14px; padding: 0; width: min(920px, 96vw); max-height: 94vh; box-shadow: 0 20px 60px rgba(0,0,0,0.35); }
.dlg::backdrop { background: rgba(10, 25, 15, 0.6); }
.dlg-inner { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
.dlg-diagram { background: #4f9a56; display: flex; align-items: center; }
.dlg-diagram .drill-diagram { width: 100%; max-height: 80vh; display: block; }
.dlg-body { padding: 18px 20px; overflow-y: auto; }
.dlg-body h2 { margin: 0 0 6px; color: var(--dark); }
.dlg-body h3 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--green); margin: 14px 0 4px; }
.dlg-body ul { margin: 0; padding-left: 18px; }
.dlg-body li { margin-bottom: 4px; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 13px; margin: 10px 0 0; }
.facts dt { color: var(--muted); font-weight: 600; }
.facts dd { margin: 0; }
.block-notes { background: #f1f8f3; border-radius: 8px; padding: 8px 10px; font-size: 14px; }
.close { margin-top: 14px; font: inherit; padding: 8px 18px; border-radius: 8px; border: 1px solid var(--green); background: #fff; color: var(--dark); cursor: pointer; }
@media (max-width: 700px) { .dlg-inner { grid-template-columns: 1fr; } .dlg-diagram .drill-diagram { max-height: 50vh; } }
@media print {
  body { background: #fff; }
  .hint { display: none; }
  .item { break-inside: avoid; }
  .head, .item, .timeline, .thumb { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;
