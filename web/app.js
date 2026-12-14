import { renderCounts, queues, renderQueue, renderDetail, historyRows, renderPreview,
  renderSources, lists, originalDraft, display } from './render.js';
import { mountMap } from './map.js';

const byId = id => document.getElementById(id);
const defaults = () => ({ days: '', tier: '', class: '' });
const all = view => [...view.leads, ...view.review, ...view.rejected];
const find = (view, cid) => all(view).find(a => a.cid === cid);

export function reconcileDraft(current, next, edits) {
  if (!edits || !current || !next) return edits;
  if (current.state === next.state && originalDraft(current) === originalDraft(next)
      && JSON.stringify(current.filings) === JSON.stringify(next.filings)) return edits;
  const older = edits.text != null && edits.text !== originalDraft(current)
    ? [edits.text, ...(edits.older ?? [])] : edits.older;
  return { older };
}

function claimMessage(before, after, undo) {
  // A fallback comparison may replace the original one without changing the total.
  const [from, to] = undo ? [after, before] : [before, after];
  // A nearby site warning can change the wording while keeping the comparison ID.
  const retained = new Map(to.draft.claims.map(c => [c.id, c.text]));
  const count = from.draft.claims.filter(c => retained.get(c.id) !== c.text).length;
  if (!count) return '';
  return (undo ? ' Restored ' : ' Removed ') + count + (count === 1 ? ' draft claim.' : ' draft claims.');
}

export function transition(model, engine, current, corrections, filters, edits, undoCid) {
  const view = engine.derive(model, corrections);
  const next = find(view, current?.cid);
  let message = 'Corrections updated.';
  if (next) {
    const moved = current.state !== next.state;
    const action = corrections.at(-1);
    const confirming = !undoCid && action?.type === 'confirm_account' && action.cid === current.cid;
    message = next.trade_name + (moved ? ' moved to ' + lists[next.state] : ' updated') + '.';
    if (confirming && current.state === 'review') {
      if (next.state === 'lead' && next.rep_confirmed && next.tier_label) {
        message = next.trade_name + ' moved to Leads as ' + next.tier_label + '.';
      } else if (next.state === 'review') {
        message = next.trade_name + ' remains in Needs review. ' + (next.state_reason || 'Check the evidence.');
      }
    }
    if (!undoCid && action?.type === 'reject_link' && action.cid === current.cid) {
      const target = current.filings.flatMap(f => f.active_links).find(l => l.lid === action.lid)?.to;
      const street = display(model.records[target]?.address);
      if (target && !next.filings.some(f => f.active_links.some(l => l.to === target))) {
        message += ' Removed ' + (street || 'the location') + ' from this account.';
      } else {
        message += ' Could not verify removal across all filings. Check the evidence.';
      }
    }
    if (current.tier !== next.tier && next.state !== 'rejected') {
      message += ' Tier changed to ' + next.tier_label + '.';
    }
    if (current.score !== next.score && next.state !== 'rejected') {
      message += ' Score changed from ' + current.score + ' to ' + next.score + '.';
    }
    message += claimMessage(current, next, undoCid === current.cid);
    if (!queues(view, filters)[next.state].includes(next)) {
      filters = defaults();
      message += ' Filters cleared to keep this account in view.';
    }
    const revised = reconcileDraft(current, next, edits);
    if (revised?.older !== edits?.older) message += ' Earlier draft edits saved below.';
    edits = revised;
  }
  return { view, next, message, filters, edits };
}

function warn(text) {
  byId('error').textContent = text;
}
function save(key, value) {
  try { localStorage.setItem(key, value); }
  catch { warn('Browser storage unavailable. Download your corrections before leaving.'); }
}
function load(key) {
  try { return localStorage.getItem(key); }
  catch { warn('Browser storage unavailable. Changes last until reload.'); }
}
function download(content, type, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function start(engine, model, mock) {
  const suffix = mock ? '.mock' : '';
  const key = 'nextunit.corrections.v1' + suffix;
  const repKey = 'nextunit.rep.v1' + suffix;
  const rep = byId('rep');
  const date = engine.formatDate;
  const drafts = new Map();
  let corrections = [];
  try {
    const saved = JSON.parse(load(key) || '[]');
    if (!Array.isArray(saved) || saved.some(c => !c?.type || !c.cid)) throw Error();
    corrections = saved;
  } catch {
    warn('Saved corrections could not be read. This session starts without them.');
  }
  rep.value = load(repKey) || '';
  let view = engine.derive(model, corrections);
  let filters = defaults();
  let current = all(view)[0];
  let state = current?.state || 'lead';
  let cleanMap;
  const queue = byId('queue');
  const detail = byId('detail');
  const account = byId('account');
  const rows = () => engine.hubspotRows(view, { rep: rep.value.trim(), today: view.as_of });

  function render(message = '') {
    const groups = queues(view, filters);
    if (!groups[state].includes(current)) current = groups[state][0];
    const scroll = queue.querySelector('.rows')?.scrollTop || 0;
    cleanMap?.();
    byId('counts').innerHTML = renderCounts(view.counts, model);
    queue.innerHTML = renderQueue(groups, state, current?.cid, filters, date);
    const box = queue.querySelector('.rows');
    box.scrollTop = scroll;
    const row = box.querySelector('[aria-current="true"]');
    if (row && (row.offsetTop < box.scrollTop || row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)) {
      box.scrollTop = row.offsetTop;
    }
    account.innerHTML = renderDetail(current, model, corrections, date, drafts.get(current?.cid));
    cleanMap = mountMap(account, current, model);
    byId('changes').textContent = message;
    if (message && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      byId('changes').animate?.([{ backgroundColor: 'var(--surface)' }, { backgroundColor: 'var(--wash)' }], 800);
    }
    const preview = rows();
    byId('preview').innerHTML = renderPreview(preview);
    byId('csv').disabled = !preview.length;
    byId('history').innerHTML = historyRows(model, corrections, undefined, all(view));
    byId('exportStatus').textContent = '';
  }
  function showAccount() {
    detail.focus({ preventScroll: true });
    detail.scrollIntoView({ block: 'start' });
  }
  function apply(updated, undoCid) {
    const result = transition(model, engine, current, updated, filters, drafts.get(current?.cid), undoCid);
    // History under Export can also undo changes to an account outside the current list.
    if (undoCid && undoCid !== current?.cid) {
      const before = find(view, undoCid), after = find(result.view, undoCid);
      const revised = reconcileDraft(before, after, drafts.get(undoCid));
      if (revised) drafts.set(undoCid, revised);
      result.message = after ? 'Undid correction for ' + after.trade_name + '. Now in ' + lists[after.state] + '.' : 'Undid correction.';
      if (before && after) result.message += claimMessage(before, after, true);
    }
    view = result.view;
    current = result.next;
    if (current) {
      state = current.state;
      if (result.edits) drafts.set(current.cid, result.edits);
    }
    filters = result.filters;
    corrections = updated;
    save(key, JSON.stringify(corrections));
    render(result.message);
    showAccount();
  }
  queue.onchange = e => {
    filters[e.target.id] = e.target.value;
    render();
    byId(e.target.id).focus({ preventScroll: true });
  };
  queue.onclick = e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.list) {
      state = button.dataset.list;
      render();
      queue.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    } else {
      current = find(view, button.dataset.cid);
      render();
      showAccount();
    }
  };
  rep.oninput = () => save(repKey, rep.value);
  account.oninput = e => {
    if (e.target.id === 'draft') {
      drafts.set(current.cid, { ...drafts.get(current.cid), text: e.target.value });
      byId('copyStatus').textContent = '';
    }
  };

  byId('workspace').addEventListener('click', async e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { correct, id, undo } = button.dataset;
    try {
      if (undo != null) {
        apply(corrections.filter((_, i) => i !== Number(undo)), corrections[undo].cid);
      } else if (correct) {
        const correction = { type: correct, cid: current.cid, at: new Date().toISOString() };
        if (correct === 'reject_link') correction.lid = id;
        if (correct === 'reject_filing') correction.fid = id;
        if (correct !== 'confirm_account') correction.reason = button.closest('details').querySelector('select').value;
        apply([...corrections, correction]);
      } else if (button.id === 'reset') {
        byId('draft').value = originalDraft(current);
        byId('draft').dispatchEvent(new Event('input', { bubbles: true }));
      } else if (button.id === 'copy') {
        const area = byId('draft'), status = byId('copyStatus');
        try {
          await navigator.clipboard.writeText(area.value);
          status.textContent = 'Copied.';
        } catch {
          area.select();
          status.textContent = 'Copy the selected text with your keyboard or device menu.';
        }
      } else if (button.id === 'csv') {
        download(engine.toCsv(rows()), 'text/csv;charset=utf-8', 'hubspot_companies.csv');
        byId('exportStatus').textContent = 'HubSpot file prepared.';
      } else if (button.id === 'json') {
        download(JSON.stringify(corrections, null, 2), 'application/json', 'corrections.json');
        byId('exportStatus').textContent = 'Corrections prepared.';
      }
    } catch {
      warn('Could not complete this action. Check the snapshot and engine before continuing.');
      byId('error').scrollIntoView();
    }
  });
  byId('asof').textContent = (mock ? 'Sample · ' : 'Snapshot ') + date(view.as_of);
  byId('sources').innerHTML = renderSources(model.meta, date);
  byId('workspace').hidden = false;
  render();
}

async function boot() {
  const mock = new URLSearchParams(location.search).get('mock') === '1';
  const engine = await import('../engine/index.js');
  let model;
  if (mock) model = (await import('./mock/model.js')).model;
  else {
    const response = await fetch(new URL('../data/out/model.json',import.meta.url));
    if (!response.ok) throw Error();
    model = await response.json();
  }
  if (model.meta.engine_version !== engine.ENGINE_VERSION) throw Error();
  start(engine, model, mock);
}

if (typeof document !== 'undefined') {
  boot().catch(() => {
    byId('workspace').hidden = true;
    byId('asof').textContent = 'Snapshot unavailable';
    warn('Unable to display accounts. Reload the page to retry.');
  });
}
