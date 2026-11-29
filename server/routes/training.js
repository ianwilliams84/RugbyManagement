import express from 'express';
import { loadSettings, loadTraining, saveTraining, newId } from '../data.js';
import { BLOCK_KINDS } from '../../public/js/drills.js';

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const settings = await loadSettings();
    res.render('training', { settings, openId: String(req.query.id || '') });
  } catch (e) { next(e); }
});

router.get('/data', async (req, res) => {
  try {
    const { plans } = await loadTraining();
    res.json({ ok: true, plans });
  } catch (e) {
    console.error('training/data failed:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const mins = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

function cleanItem(raw) {
  const kind = Object.hasOwn(BLOCK_KINDS, raw?.kind) ? raw.kind : 'custom';
  return {
    id: /^[\w-]{1,40}$/.test(raw?.id || '') ? raw.id : newId('ti'),
    kind,
    drillId: kind === 'drill' ? str(raw.drillId, 40) : '',
    title: str(raw.title, 100),
    minutes: mins(raw.minutes, 120),
    notes: str(raw.notes, 500),
  };
}

function cleanPlan(b, existing = {}) {
  return {
    ...existing,
    title: str(b.title, 100),
    date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '',
    start: /^\d{2}:\d{2}$/.test(b.start || '') ? b.start : '',
    team: [0, 1, 2, 3].includes(Number(b.team)) ? Number(b.team) : 0,
    length: mins(b.length, 300),
    goals: str(b.goals, 1000),
    items: (Array.isArray(b.items) ? b.items : []).slice(0, 60).map(cleanItem),
    updatedAt: new Date().toISOString(),
  };
}

router.post('/save', async (req, res, next) => {
  try {
    const b = req.body || {};
    const data = await loadTraining();
    let plan;
    const i = b.id ? data.plans.findIndex(p => p.id === b.id) : -1;
    if (b.id && i < 0) return res.status(404).json({ ok: false, error: 'Plan not found' });
    if (i >= 0) {
      plan = cleanPlan(b, data.plans[i]);
      data.plans[i] = plan;
    } else {
      plan = { id: newId('tp'), ...cleanPlan(b) };
      data.plans.push(plan);
    }
    await saveTraining(data);
    res.json({ ok: true, plan });
  } catch (e) { next(e); }
});

router.post('/delete', async (req, res, next) => {
  try {
    const data = await loadTraining();
    const before = data.plans.length;
    data.plans = data.plans.filter(p => p.id !== req.body?.id);
    if (data.plans.length === before) return res.status(404).json({ ok: false, error: 'Plan not found' });
    await saveTraining(data);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default router;
