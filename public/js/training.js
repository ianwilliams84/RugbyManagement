import { DRILLS, FOCUSES, BLOCK_KINDS, SESSION_TEMPLATES, drillById, focusColour } from './drills.js';
import { createDiagram, animate, freezeAll, restart } from './drillDiagram.js';
import { exportPlanHtml, exportPlanPdf } from './planExport.js';

const init = JSON.parse(document.getElementById('initial-data').textContent);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayIso = () => new Date().toLocaleDateString('en-CA');
const localId = () => `ti-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const DRINKS_COLOUR = '#74c0fc';
const KIND_COLOUR = { warmup: '#e3a008', drinks: DRINKS_COLOUR, talk: '#adb5bd', game: '#364fc7', cooldown: '#495057', custom: '#868e96' };

let plans = [];
let plan = null;          // the session being edited
let libFocus = 'All';
let dlgDrill = null;

const blankPlan = () => ({ id: null, title: '', date: todayIso(), start: '', team: 0, length: 60, goals: '', items: [] });

function makeItem(kind, drillId) {
  const k = BLOCK_KINDS[kind] || BLOCK_KINDS.custom;
  const drill = kind === 'drill' ? drillById[drillId] : null;
  return {
    id: localId(), kind, drillId: drill ? drill.id : '',
    title: drill ? drill.name : (kind === 'custom' ? '' : k.label),
    minutes: drill ? drill.minutes : k.minutes, notes: '',
  };
}
const itemColour = (it) => (it.kind === 'drill' ? focusColour(drillById[it.drillId]?.focus[0]) : KIND_COLOUR[it.kind] || '#868e96');

// ── Saving ─────────────────────────────────────────────────────────────────
// Every change saves itself shortly afterwards. Saves run one at a time, so a
// brand-new plan gets its id before the next save goes out.
let saveTimer = 0;
let saving = false;
let again = false;
let dirty = false;

function changed() {
  dirty = true;
  $('save-status').textContent = 'Unsaved changes…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 700);
}

async function saveNow() {
  clearTimeout(saveTimer);
  if (saving) { again = true; return; }
  saving = true;
  dirty = false;
  const target = plan;
  $('save-status').textContent = 'Saving…';
  try {
    const res = await fetch('/training/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(target) });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || res.statusText);
    target.id = json.plan.id;
    target.updatedAt = json.plan.updatedAt;
    const i = plans.findIndex(p => p.id === json.plan.id);
    const copy = JSON.parse(JSON.stringify(target));
    if (i >= 0) plans[i] = copy; else plans.unshift(copy);
    if (target === plan) setUrl(plan.id);
    renderPicker();
    renderHistory();
    $('save-status').textContent = `Saved ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  } catch (e) {
    dirty = true;
    $('save-status').textContent = `Couldn't save: ${e.message}`;
  } finally {
    saving = false;
    if (again) { again = false; saveNow(); }
  }
}

window.addEventListener('beforeunload', (e) => { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });

function setUrl(id) {
  const u = new URL(location.href);
  if (id) u.searchParams.set('id', id); else u.searchParams.delete('id');
  history.replaceState(null, '', u);
}

// ── Session picker and fields ──────────────────────────────────────────────
function fmtDate(iso) {
  if (!iso) return 'No date';
  const d = new Date(iso + 'T00:00');
  return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function renderPicker() {
  const sel = $('plan-select');
  const opts = plans.map(p => `<option value="${esc(p.id)}">${esc(fmtDate(p.date))} · ${esc(p.title || 'Untitled session')}</option>`);
  if (!plan.id) opts.unshift(`<option value="">New session (not saved yet)</option>`);
  sel.innerHTML = opts.join('');
  sel.value = plan.id || '';
  $('dup-plan').disabled = !plan.id;
  $('del-plan').disabled = !plan.id;
}

const FIELDS = { title: 'p-title', date: 'p-date', start: 'p-start', team: 'p-team', length: 'p-length', goals: 'p-goals' };
function renderFields() {
  for (const [k, id] of Object.entries(FIELDS)) $(id).value = plan[k] ?? '';
}
for (const [k, id] of Object.entries(FIELDS)) {
  $(id).addEventListener('input', () => {
    const v = $(id).value;
    plan[k] = (k === 'team' || k === 'length') ? Number(v) || 0 : v;
    if (k === 'start' || k === 'length') renderTimes();
    changed();
  });
}

function openPlan(p) {
  plan = p ? JSON.parse(JSON.stringify(p)) : blankPlan();
  plan.items = Array.isArray(plan.items) ? plan.items : [];
  setUrl(plan.id);
  $('save-status').textContent = '';
  renderPicker();
  renderFields();
  renderPlan();
  renderHistory();
}

$('plan-select').addEventListener('change', async () => {
  if (dirty) await saveNow();
  openPlan(plans.find(p => p.id === $('plan-select').value));
});
$('new-plan').addEventListener('click', async () => {
  if (dirty) await saveNow();
  openPlan(null);
  $('p-title').focus();
});
async function duplicatePlan(source) {
  if (dirty) await saveNow();
  const copy = JSON.parse(JSON.stringify(source));
  openPlan({ ...copy, id: null, updatedAt: undefined, title: `${copy.title || 'Untitled session'} (copy)`, date: todayIso(), items: copy.items.map(it => ({ ...it, id: localId() })) });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  saveNow();
}

async function deletePlan(target) {
  if (!target?.id || !confirm(`Delete "${target.title || 'Untitled session'}" (${fmtDate(target.date)})? This can't be undone.`)) return;
  const isOpen = target.id === plan.id;
  if (isOpen) { clearTimeout(saveTimer); dirty = false; }
  const res = await fetch('/training/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: target.id }) });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) { $('save-status').textContent = `Couldn't delete: ${json.error || res.statusText}`; return; }
  plans = plans.filter(p => p.id !== target.id);
  if (isOpen) openPlan(plans[0] || null);
  else renderPicker();
  renderHistory();
}

async function switchTo(p) {
  if (dirty) await saveNow();
  openPlan(p);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('dup-plan').addEventListener('click', () => duplicatePlan(plan));
$('del-plan').addEventListener('click', () => deletePlan(plan));
$('save-plan').addEventListener('click', () => saveNow());

// ── Drill library ──────────────────────────────────────────────────────────
const cards = [];
function buildLibrary() {
  const chips = ['All', ...FOCUSES.map(f => f.id)];
  $('focus-chips').innerHTML = chips.map(f => `<button type="button" class="tp-chip" data-focus="${esc(f)}" style="--chip:${f === 'All' ? 'var(--club-green)' : focusColour(f)}">${esc(f)}</button>`).join('');
  $('focus-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.tp-chip');
    if (!b) return;
    libFocus = b.dataset.focus;
    filterLibrary();
  });
  $('lib-search').addEventListener('input', filterLibrary);

  const box = $('lib-cards');
  for (const d of DRILLS) {
    const card = document.createElement('article');
    card.className = 'tp-card';
    card.draggable = true;
    card.dataset.id = d.id;
    card.innerHTML = `
      <div class="tp-card-diagram"></div>
      <div class="tp-card-body">
        <h3>${esc(d.name)}</h3>
        <div class="tp-tags">${tags(d.focus)}</div>
        <p class="muted small">${esc(d.summary)}</p>
      </div>
      <div class="tp-card-foot">
        <span class="muted small">${d.minutes} min · ${esc(d.players)}</span>
        <span>
          <button type="button" class="btn small tp-info">Details</button>
          <button type="button" class="btn small primary tp-add">Add</button>
        </span>
      </div>`;
    const diag = animate(createDiagram(d));
    card.querySelector('.tp-card-diagram').appendChild(diag.svg);
    card.querySelector('.tp-add').addEventListener('click', () => addItem(makeItem('drill', d.id)));
    card.querySelector('.tp-info').addEventListener('click', () => openDialog(d));
    card.querySelector('.tp-card-diagram').addEventListener('click', () => openDialog(d));
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', `drill:${d.id}`);
      e.dataTransfer.effectAllowed = 'copy';
    });
    box.appendChild(card);
    cards.push({ card, drill: d, text: `${d.name} ${d.summary} ${d.focus.join(' ')} ${d.equipment}`.toLowerCase() });
  }
  filterLibrary();
}

function filterLibrary() {
  const q = $('lib-search').value.trim().toLowerCase();
  for (const { card, drill, text } of cards) {
    card.hidden = !((libFocus === 'All' || drill.focus.includes(libFocus)) && (!q || text.includes(q)));
  }
  document.querySelectorAll('.tp-chip').forEach(b => b.classList.toggle('on', b.dataset.focus === libFocus));
}

const tags = (focus) => focus.map(f => `<span class="tp-tag" style="--tag:${focusColour(f)}">${esc(f)}</span>`).join('');

// ── Drill details ──────────────────────────────────────────────────────────
function openDialog(d) {
  dlgDrill = d;
  const box = $('dlg-diagram');
  box.innerHTML = '';
  const diag = animate(createDiagram(d, { className: 'large' }));
  box.appendChild(diag.svg);
  restart(diag);
  $('dlg-name').textContent = d.name;
  $('dlg-tags').innerHTML = tags(d.focus);
  $('dlg-summary').textContent = d.summary;
  $('dlg-mins').textContent = `${d.minutes} min`;
  $('dlg-players').textContent = d.players;
  $('dlg-kit').textContent = d.equipment;
  $('dlg-points').innerHTML = d.points.map(p => `<li>${esc(p)}</li>`).join('');
  $('dlg-prog-box').hidden = !d.progressions?.length;
  $('dlg-prog').innerHTML = (d.progressions || []).map(p => `<li>${esc(p)}</li>`).join('');
  $('drill-dialog').showModal();
  $('drill-dialog').scrollTop = 0;
}
$('dlg-add').addEventListener('click', () => {
  if (dlgDrill) addItem(makeItem('drill', dlgDrill.id));
  $('drill-dialog').close();
});
$('drill-dialog').addEventListener('click', (e) => { if (e.target === $('drill-dialog')) $('drill-dialog').close(); });

// ── The plan ───────────────────────────────────────────────────────────────
function buildQuickAdd() {
  $('quick-add').innerHTML = Object.entries(BLOCK_KINDS).filter(([k]) => k !== 'drill')
    .map(([k, v]) => `<button type="button" class="btn small" data-kind="${k}">+ ${v.icon} ${esc(v.label)}</button>`).join('');
  $('quick-add').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kind]');
    if (b) addItem(makeItem(b.dataset.kind));
  });
}

function addItem(item, index = plan.items.length) {
  plan.items.splice(index, 0, item);
  renderPlan();
  changed();
  const li = $('plan-items').querySelector(`[data-id="${CSS.escape(item.id)}"]`);
  li?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  li?.classList.add('just-added');
}

function applyTemplate(t) {
  plan.items = t.items.map(([kind, ref, minutes, notes]) => {
    const it = makeItem(kind, kind === 'drill' ? ref : undefined);
    if (kind !== 'drill' && ref) it.title = ref;
    if (minutes != null) it.minutes = minutes;
    if (notes) it.notes = notes;
    return it;
  });
  if (!plan.title && t.id !== 'basic') plan.title = t.name;
  if (!plan.goals && t.goals) plan.goals = t.goals;
  if (t.length) plan.length = t.length;
  renderFields();
  renderPlan();
  changed();
}

function renderPlan() {
  const ol = $('plan-items');
  ol.innerHTML = '';
  if (!plan.items.length) {
    ol.innerHTML = `<li class="tp-empty">
      <p>Drag drills here from the library, or use the buttons above to add warm-ups, drinks breaks and talks.</p>
      <p>Or start from a ready-made session:</p>
      <div class="tp-templates">${SESSION_TEMPLATES.map(t => `<button type="button" class="btn small" data-template="${esc(t.id)}" title="${esc(t.goals)}">${esc(t.name)}</button>`).join('')}</div>
    </li>`;
    ol.querySelector('.tp-templates').addEventListener('click', (e) => {
      const t = SESSION_TEMPLATES.find(x => x.id === e.target.closest('[data-template]')?.dataset.template);
      if (t) applyTemplate(t);
    });
  }
  plan.items.forEach((it, i) => ol.appendChild(itemRow(it, i)));
  renderTimes();
}

function itemRow(it, i) {
  const li = document.createElement('li');
  const drill = it.kind === 'drill' ? drillById[it.drillId] : null;
  const k = BLOCK_KINDS[it.kind] || BLOCK_KINDS.custom;
  li.className = `tp-item kind-${it.kind}`;
  li.dataset.id = it.id;
  li.style.setProperty('--item', itemColour(it));
  li.innerHTML = `
    <div class="tp-handle" title="Drag to reorder">⋮⋮</div>
    <div class="tp-time"><strong></strong><span></span></div>
    <div class="tp-thumb">${drill ? '' : `<span class="tp-icon">${k.icon}</span>`}</div>
    <div class="tp-body">
      <div class="tp-head">${drill
        ? `<span class="tp-name">${esc(drill.name)}</span><span class="tp-tags">${tags(drill.focus)}</span>`
        : it.kind === 'drill'
          ? `<span class="tp-name muted">${esc(it.title || 'Drill')} (no longer in the library)</span>`
          : `<input class="tp-title" value="${esc(it.title)}" placeholder="${esc(k.label)}" aria-label="Block title">`}</div>
      <input class="tp-notes" value="${esc(it.notes)}" placeholder="${it.kind === 'drinks' ? 'Notes…' : 'Notes: groups, focus, progressions…'}" aria-label="Notes">
    </div>
    <div class="tp-mins">
      <button type="button" class="btn small tp-less" aria-label="One minute less">−</button>
      <input type="number" min="0" max="120" value="${it.minutes}" aria-label="Minutes">
      <span class="muted small">min</span>
      <button type="button" class="btn small tp-more" aria-label="One minute more">+</button>
    </div>
    <div class="tp-tools">
      <button type="button" class="btn small tp-up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button type="button" class="btn small tp-down" aria-label="Move down" ${i === plan.items.length - 1 ? 'disabled' : ''}>↓</button>
      <button type="button" class="btn small danger tp-x" aria-label="Remove">×</button>
    </div>`;
  if (drill) {
    const diag = animate(createDiagram(drill, { className: 'thumb' }));
    const thumb = li.querySelector('.tp-thumb');
    thumb.appendChild(diag.svg);
    thumb.title = 'Show drill details';
    thumb.addEventListener('click', () => openDialog(drill));
  }
  const minsInput = li.querySelector('.tp-mins input');
  const setMins = (v) => {
    it.minutes = Math.max(0, Math.min(120, Math.round(Number(v) || 0)));
    minsInput.value = it.minutes;
    renderTimes();
    changed();
  };
  minsInput.addEventListener('input', () => {
    it.minutes = Math.max(0, Math.min(120, Math.round(Number(minsInput.value) || 0)));
    renderTimes();
    changed();
  });
  minsInput.addEventListener('change', () => setMins(minsInput.value));
  li.querySelector('.tp-less').addEventListener('click', () => setMins(it.minutes - 1));
  li.querySelector('.tp-more').addEventListener('click', () => setMins(it.minutes + 1));
  li.querySelector('.tp-title')?.addEventListener('input', (e) => { it.title = e.target.value; renderTimes(); changed(); });
  li.querySelector('.tp-notes').addEventListener('input', (e) => { it.notes = e.target.value; changed(); });
  li.querySelector('.tp-up').addEventListener('click', () => move(it, -1));
  li.querySelector('.tp-down').addEventListener('click', () => move(it, 1));
  li.querySelector('.tp-x').addEventListener('click', () => {
    plan.items = plan.items.filter(x => x !== it);
    renderPlan();
    changed();
  });
  // Rows drag from the handle or the time only: a draggable row would stop
  // the mouse selecting text in its inputs.
  for (const grip of li.querySelectorAll('.tp-handle, .tp-time')) {
    grip.addEventListener('pointerdown', () => { li.draggable = true; });
  }
  li.addEventListener('pointerup', () => { li.draggable = false; });
  li.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', `item:${it.id}`);
    e.dataTransfer.effectAllowed = 'move';
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => { li.classList.remove('dragging'); li.draggable = false; });
  return li;
}

function move(it, by) {
  const i = plan.items.indexOf(it);
  const j = i + by;
  if (i < 0 || j < 0 || j >= plan.items.length) return;
  [plan.items[i], plan.items[j]] = [plan.items[j], plan.items[i]];
  renderPlan();
  changed();
}

// Drop target: the gap nearest the pointer.
const ol = $('plan-items');
function dropIndex(y) {
  const rows = [...ol.querySelectorAll('.tp-item')];
  const i = rows.findIndex(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
  return i < 0 ? rows.length : i;
}
function showDrop(i) {
  const rows = [...ol.querySelectorAll('.tp-item')];
  rows.forEach((r, k) => { r.classList.toggle('drop-before', k === i); r.classList.toggle('drop-after', i === rows.length && k === rows.length - 1); });
  ol.classList.toggle('drop-into', i === 0 && !rows.length);
}
ol.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed === 'copy' ? 'copy' : 'move';
  showDrop(dropIndex(e.clientY));
});
ol.addEventListener('dragleave', (e) => { if (!ol.contains(e.relatedTarget)) showDrop(-1); });
ol.addEventListener('drop', (e) => {
  e.preventDefault();
  const at = dropIndex(e.clientY);
  showDrop(-1);
  const [type, id] = String(e.dataTransfer.getData('text/plain')).split(':');
  if (type === 'drill' && drillById[id]) addItem(makeItem('drill', id), at);
  else if (type === 'item') {
    const from = plan.items.findIndex(x => x.id === id);
    if (from < 0) return;
    const [it] = plan.items.splice(from, 1);
    plan.items.splice(at > from ? at - 1 : at, 0, it);
    renderPlan();
    changed();
  }
});

// ── Times, totals, timeline, kit list ──────────────────────────────────────
const clock = (start, offset) => {
  if (!/^\d{2}:\d{2}$/.test(start || '')) {
    return `${Math.floor(offset / 60)}:${String(offset % 60).padStart(2, '0')}`;
  }
  const [h, m] = start.split(':').map(Number);
  const t = (h * 60 + m + offset) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function timings(p = plan) {
  let t = 0;
  return p.items.map(it => { const from = t; t += it.minutes; return { it, from, to: t }; });
}

function renderTimes() {
  const rows = timings();
  const total = rows.length ? rows[rows.length - 1].to : 0;
  for (const { it, from, to } of rows) {
    const li = ol.querySelector(`[data-id="${CSS.escape(it.id)}"]`);
    if (!li) continue;
    li.querySelector('.tp-time strong').textContent = clock(plan.start, from);
    li.querySelector('.tp-time span').textContent = clock(plan.start, to);
  }
  const target = Number(plan.length) || 0;
  const left = target - total;
  const totalEl = $('plan-total');
  totalEl.textContent = target
    ? `${total} of ${target} min · ${left >= 0 ? `${left} min spare` : `${-left} min over`}`
    : `${total} min`;
  totalEl.classList.toggle('over', target > 0 && left < 0);

  const scale = Math.max(total, target, 1);
  $('timeline').innerHTML = rows.filter(r => r.it.minutes > 0).map(({ it, from }) => {
    const name = it.kind === 'drill' ? (drillById[it.drillId]?.name || 'Drill') : (it.title || BLOCK_KINDS[it.kind]?.label || '');
    return `<span style="left:${(from / scale) * 100}%;width:${(it.minutes / scale) * 100}%;background:${itemColour(it)}" title="${esc(`${clock(plan.start, from)} ${name} (${it.minutes} min)`)}"></span>`;
  }).join('') + (target ? `<i class="tp-target" style="left:${(target / scale) * 100}%"></i>` : '');

  const kit = [...new Set(plan.items.map(it => drillById[it.drillId]?.equipment).filter(e => e && e !== 'None'))];
  $('equipment').innerHTML = kit.length ? `<strong>Kit for this session:</strong> ${kit.map(esc).join(' · ')}` : '';
}

// ── Print ──────────────────────────────────────────────────────────────────
function buildPrint() {
  const box = $('tp-print');
  const team = Number(plan.team) ? init.teamNames[plan.team - 1] : '';
  const rows = timings();
  const total = rows.length ? rows[rows.length - 1].to : 0;
  const meta = [fmtDate(plan.date), plan.start && `${clock(plan.start, 0)}–${clock(plan.start, total)}`, team, `${total} min`].filter(Boolean);
  box.innerHTML = `
    <header class="tpp-head">
      <img src="/brand/crest" alt="">
      <div>
        <h1>${esc(plan.title || 'Training session')}</h1>
        <p>${meta.map(esc).join(' · ')}</p>
        ${plan.goals ? `<p class="tpp-goals">${esc(plan.goals)}</p>` : ''}
      </div>
    </header>
    <ol class="tpp-items"></ol>
    ${$('equipment').innerHTML ? `<p class="tpp-kit">${$('equipment').innerHTML}</p>` : ''}`;
  const list = box.querySelector('.tpp-items');
  for (const { it, from, to } of rows) {
    const drill = it.kind === 'drill' ? drillById[it.drillId] : null;
    const k = BLOCK_KINDS[it.kind] || BLOCK_KINDS.custom;
    const li = document.createElement('li');
    li.className = `tpp-item ${drill ? 'has-drill' : ''}`;
    li.style.setProperty('--item', itemColour(it));
    li.innerHTML = `
      <div class="tpp-time"><strong>${clock(plan.start, from)}</strong><span>${it.minutes} min</span></div>
      ${drill ? '<div class="tpp-diagram"></div>' : ''}
      <div class="tpp-body">
        <h2>${drill ? esc(drill.name) : `${k.icon} ${esc(it.title || k.label)}`}</h2>
        ${drill ? `<p>${esc(drill.summary)}</p><ul>${drill.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        ${drill?.progressions?.length ? `<p class="tpp-prog"><strong>Make it harder:</strong> ${drill.progressions.map(esc).join(' · ')}</p>` : ''}
        ${it.notes ? `<p class="tpp-notes">${esc(it.notes)}</p>` : ''}
      </div>`;
    if (drill) li.querySelector('.tpp-diagram').appendChild(createDiagram(drill).svg);
    list.appendChild(li);
  }
}
$('print-plan').addEventListener('click', () => window.print());

// ── Download as HTML or PDF ────────────────────────────────────────────────
// Both are built in planExport.js; the PDF is printed by the server.
async function downloadPlan(p, btn, format = 'html') {
  const rows = timings(p);
  const total = rows.length ? rows[rows.length - 1].to : 0;
  const team = Number(p.team) ? init.teamNames[p.team - 1] : '';
  const title = p.title || 'Training session';
  const drills = {};
  for (const it of p.items) if (it.kind === 'drill' && drillById[it.drillId]) drills[it.drillId] = drillById[it.drillId];
  const data = {
    title,
    meta: [fmtDate(p.date), p.start && `${clock(p.start, 0)}–${clock(p.start, total)}`, team, `${total} min`, init.clubName].filter(Boolean),
    goals: p.goals || '',
    total,
    length: Number(p.length) || 0,
    kit: [...new Set(p.items.map(it => drillById[it.drillId]?.equipment).filter(e => e && e !== 'None'))],
    items: rows.map(({ it, from, to }) => {
      const k = BLOCK_KINDS[it.kind] || BLOCK_KINDS.custom;
      const drill = it.kind === 'drill' ? drillById[it.drillId] : null;
      return {
        time: clock(p.start, from), end: clock(p.start, to), minutes: it.minutes, colour: itemColour(it),
        icon: k.icon, label: drill ? drill.name : (it.title || k.label), notes: it.notes || '', drillId: drill ? drill.id : '',
      };
    }),
    drills,
    focusColours: Object.fromEntries(FOCUSES.map(f => [f.id, f.colour])),
  };
  const safe = `${p.date || ''} ${title}`.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').slice(0, 80);
  const name = `${safe || 'Training session'}.${format}`;
  if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
  try {
    if (format === 'pdf') {
      $('save-status').textContent = 'Making the PDF with moving diagrams: about half a minute…';
      await exportPlanPdf(data, name);
      $('save-status').textContent = 'PDF downloaded.';
    }
    else await exportPlanHtml(data, name);
  } catch (e) { $('save-status').textContent = `Couldn't build the ${format.toUpperCase()}: ${e.message}`; }
  finally { if (btn) { btn.disabled = false; btn.classList.remove('is-busy'); } }
}
for (const b of document.querySelectorAll('.tp-session .dl-btn, .tp-plan .dl-btn')) {
  b.addEventListener('click', () => downloadPlan(plan, b, b.dataset.format));
}
// The same little file icons as the buttons in the page, for the history rows.
const fileIcon = (format) => document.querySelector(`.dl-btn[data-format="${format}"] .file-icon`)?.outerHTML || '';

// ── Session history ────────────────────────────────────────────────────────
// Every saved plan: upcoming soonest first, then past most recent first, with
// a search and team filter. The open plan is highlighted.
function planSummary(p) {
  const rows = timings(p);
  const total = rows.length ? rows[rows.length - 1].to : 0;
  const names = p.items.map(it => (it.kind === 'drill' ? drillById[it.drillId]?.name : '')).filter(Boolean);
  return { total, names };
}
const fmtSaved = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function historyRow(p) {
  const { total, names } = planSummary(p);
  const team = Number(p.team) ? init.teamNames[p.team - 1] : 'All teams';
  const time = p.start ? `${clock(p.start, 0)}–${clock(p.start, total)}` : '';
  const open = p.id === plan.id;
  return `<tr class="${open ? 'is-open' : ''}" data-id="${esc(p.id)}">
    <td class="nowrap"><strong>${esc(fmtDate(p.date))}</strong>${p.date ? `<div class="muted small">${esc(p.date.slice(0, 4))}</div>` : ''}</td>
    <td><a href="#" class="th-open"><strong>${esc(p.title || 'Untitled session')}</strong></a>${open ? ' <span class="th-badge">open</span>' : ''}
      ${p.goals ? `<div class="muted small th-goals">${esc(p.goals)}</div>` : ''}</td>
    <td>${esc(team || '')}</td>
    <td class="nowrap">${esc(time)}<div class="muted small">${total} min${p.length ? ` of ${p.length}` : ''}</div></td>
    <td class="th-drills muted small">${names.length ? esc(names.join(' · ')) : '—'}</td>
    <td class="nowrap muted small">${esc(fmtSaved(p.updatedAt))}</td>
    <td class="row-actions nowrap">
      <button type="button" class="btn small th-open">Open</button>
      <button type="button" class="btn small th-dup">Duplicate</button>
      <button type="button" class="btn small dl-btn th-dl" data-format="html" title="Download as a web page with moving diagrams">${fileIcon('html')} HTML</button>
      <button type="button" class="btn small dl-btn th-dl" data-format="pdf" title="Download as a PDF">${fileIcon('pdf')} PDF</button>
      <button type="button" class="btn small danger th-del" aria-label="Delete">×</button>
    </td>
  </tr>`;
}

function renderHistory() {
  const box = $('history-body');
  if (!box) return;
  const q = $('history-search').value.trim().toLowerCase();
  const team = Number($('history-team').value) || 0;
  const matches = plans.filter(p => {
    if (team && Number(p.team) !== team && Number(p.team) !== 0) return false;
    if (!q) return true;
    const { names } = planSummary(p);
    return `${p.title} ${p.goals} ${names.join(' ')} ${p.items.map(it => `${it.title} ${it.notes}`).join(' ')}`.toLowerCase().includes(q);
  });
  const today = todayIso();
  const upcoming = matches.filter(p => p.date && p.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = matches.filter(p => !p.date || p.date < today).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('history-count').textContent = plans.length ? `· ${plans.length} saved` : '';
  const section = (label, list) => (list.length
    ? `<tr class="th-group"><th colspan="7">${label} <span class="muted small">· ${list.length}</span></th></tr>${list.map(historyRow).join('')}`
    : '');
  box.innerHTML = (section('Upcoming', upcoming) + section('Past', past))
    || `<tr><td colspan="7" class="muted">${plans.length ? 'No sessions match.' : 'No saved sessions yet. Each plan saves itself as you build it.'}</td></tr>`;
}

$('history-body').addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-id]');
  const p = row && plans.find(x => x.id === row.dataset.id);
  if (!p) return;
  const live = p.id === plan.id ? plan : p;   // the open plan may have newer edits
  if (e.target.closest('.th-open')) {
    e.preventDefault();
    if (p.id !== plan.id) switchTo(p); else window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (e.target.closest('.th-dup')) duplicatePlan(live);
  else if (e.target.closest('.th-dl')) {
    const b = e.target.closest('.th-dl');
    downloadPlan(live, b, b.dataset.format);
  }
  else if (e.target.closest('.th-del')) deletePlan(p);
});
$('history-search').addEventListener('input', renderHistory);
$('history-team').addEventListener('change', renderHistory);

window.addEventListener('beforeprint', () => { freezeAll(true); buildPrint(); });
window.addEventListener('afterprint', () => freezeAll(false));

// ── Start ──────────────────────────────────────────────────────────────────
buildLibrary();
buildQuickAdd();
openPlan(null);
try {
  const res = await fetch('/training/data');
  const json = await res.json();
  if (!json.ok) throw new Error(json.error);
  plans = json.plans;
  // Don't throw away anything typed into the blank plan while this loaded.
  if (dirty || saving) renderPicker();
  else openPlan(plans.find(p => p.id === init.openId) || plans[0] || null);
  renderHistory();
} catch (e) {
  $('save-status').textContent = `Couldn't load saved sessions: ${e.message}`;
}
