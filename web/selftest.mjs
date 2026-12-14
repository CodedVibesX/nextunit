import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as engine from '../engine/index.js';
import { model as mock } from './mock/model.js';
import { transition, reconcileDraft } from './app.js';
import { fit, mapPoints, project, zoom } from './map.js';
import { display, historyRows, renderCounts, renderQueue, renderDetail, renderPreview, renderSources, queues } from './render.js';
import { otherPlaces } from '../engine/text.js';

const date = engine.formatDate;
const file = path => new URL(path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8');
const shell = read('../index.html');
assert.ok(shell.includes('rel="icon"') && existsSync(file('./icon.png')));
const forbidden = new RegExp('\\b(?:' + engine.FORBIDDEN_WORDS.join('|') + ')\\b', 'i');
function checkCopy(html, context, filed = []) {
  // Round 2 permits the exact label only in an explicit rep decision.
  html = html.replaceAll('<span class="repDecision">Confirmed by rep</span>', '');
  const attrs = [...html.matchAll(/(?:aria-label|placeholder|title)="([^"]*)"/g)].map(m => m[1]);
  let copy = [html.replace(/<[^>]*>/g, ' '), ...attrs].join(' ').replace(/\s+/g, ' ');
  for (const sentence of engine.ALLOWED_SENTENCES) copy = copy.replaceAll(sentence, '');
  // Preserve the spelling of exact names and addresses from records. Still scan
  // their words and dates, and check all punctuation added by the page.
  for (const value of filed) copy = copy.replaceAll(value, value.replace(/[-\u2013\u2014]/g, ' '));
  for (const re of [forbidden, /[\u2013\u2014]|\p{L}-\p{L}|\d{4}-\d\d-\d\d/u]) {
    const m = re.exec(copy);
    if (m) assert.fail(context + ' copy: ' + copy.slice(Math.max(0, m.index - 22), m.index + 24));
  }
  assert.doesNotMatch(html, /\s(?:on\w+|style)=["']/i);
}

function checkModel(model, label) {
  const filed = new Set(Object.values(model.records).flatMap(r => [r.trade_name, r.legal_name, r.address])
    .filter(v => v && /[\u2013\u2014]|\p{L}-\p{L}/u.test(v))
    .map(v => v.replaceAll('&', '&amp;').replaceAll("'", '&#39;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')));
  const view = engine.derive(model);
  const rows = engine.hubspotRows(view, { rep: 'Sample rep', today: view.as_of });
  assert.equal(rows.length, view.leads.length);
  assert.ok(rows[0]['Company owner'] === 'Sample rep');
  assert.ok(engine.toCsv(rows).includes('Sample rep'));
  const groups = queues(view, {});
  const strip = String(renderCounts(view.counts, model));
  const screen = [shell, strip, ...Object.keys(groups).map(k => renderQueue(groups, k, '', {}, date)),
    renderSources(model.meta, date), renderPreview(rows)].join('');
  for (const s of [...engine.ALLOWED_SENTENCES, 'Candidates', 'Needs review', 'Rejected', 'Download HubSpot file',
    'Download corrections', 'Sources and method', rows[0].nextunit_key]) assert.ok(screen.includes(s), s);
  checkCopy(screen, label, filed);
  assert.match(strip, /Screened[\s\S]+Set aside[\s\S]+Candidates[\s\S]+Results/);
  let nearby = 0, mapped = 0, filled = 0, hollow = 0;
  assert.match(strip, /Duplicates merged[\s\S]+Same address/);
  const c = view.counts;
  const candidateCount = c.state_food_drink - c.duplicates_merged - c.same_address_only - c.no_link;
  const n = x => x.toLocaleString('en-US');
  const line = `${n(c.state_food_drink)} food and drink applications: ${n(candidateCount)} in candidate filings, ${n(c.duplicates_merged)} merged as duplicates, ${n(c.same_address_only)} at an address the applicant already has, ${n(c.no_link)} with no link.`;
  assert.ok(strip.includes(line), line);
  assert.doesNotMatch(String(renderCounts(c, {})), /food and drink applications/);
  console.log('PASS', line);
  let total = 0;
  for (const a of Object.values(groups).flat()) {
    const detail = String(renderDetail(a, model, [], date));
    const badge = { verified: 'Verified link', probable: 'Probable link', name_only: 'Name match only' }[a.tier];
    assert.ok(screen.includes(badge) && detail.split(badge).length >= 4, a.cid + ' link labels');
    assert.ok(detail.includes(a.tier_label) && detail.includes('What the records do not say'));
    assert.ok(detail.includes(a.why_now.date_text) && detail.includes(a.why_now.source_name));
    assert.match(detail, /<details class="scoring" open>/);
    const parts = [...a.score_parts].sort((a,b) => b.points - a.points || b.max - a.max);
    let offset = detail.indexOf('Score breakdown');
    for (const part of parts) {
      offset = detail.indexOf('<dt><span>' + part.label + '</span>', offset + 1);
      assert.ok(offset > 0, a.cid + ' score part order');
    }
    for (const s of ['Score breakdown', 'Why now', 'Locations', 'Timeline', 'Evidence', 'Reject this match',
      'Reject this filing', 'Account brief', 'Nothing is sent from this page.', 'Copy', 'Reset', engine.UNCERTAINTY_LINE]) {
      assert.ok(detail.includes(s), a.cid + ' missing ' + s);
    }
    if (a.state === 'review') {
      const reason = String(a.state_reason).replaceAll('&', '&amp;').replaceAll("'", '&#39;')
        .replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const afterHeader = detail.split('/ 100</div></div>')[1]?.trimStart();
      assert.ok(a.state_reason && afterHeader?.startsWith('<div class="why review"><div class="caveat"><b>Why review</b><span>' + reason + '</span>'),
        a.cid + ' review reason must immediately follow the header');
      assert.match(afterHeader, /data-correct="confirm_account">Confirm this account[\s\S]+Reject this account[\s\S]+Why now/);
    }
    const { points, groups: locations } = mapPoints(a, model.records);
    const extra = otherPlaces(a);
    assert.equal(locations.counted.size, a.existing_count);
    assert.equal(locations.name.size + locations.nearby.size,
      [...extra.matchAll(/(\d+) /g)].reduce((sum, m) => sum + Number(m[1]), 0));
    if (extra) assert.ok(detail.includes(extra), a.cid);
    const solid = points.filter(p => p.kind === 'counted');
    const outline = points.filter(p => p.kind === 'name' || p.kind === 'nearby');
    assert.ok(solid.every(p => a.existing.some(e => e.rid === p.r.rid)));
    assert.ok(outline.every(p => !a.existing.some(e => e.rid === p.r.rid)));
    assert.equal(detail.split('class="mark counted"').length - 1, solid.length);
    assert.equal(detail.split('class="mark uncounted"').length - 1, outline.length);
    filled += solid.length;
    hollow += outline.length;
    if (points.length) {
      for (const b of ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island']) {
        assert.ok(detail.includes('class="borough" aria-hidden="true">' + b + '</span>'));
      }
      for (const width of [300, 520, 820]) {
        const frame = fit(points.map(p => p.xy), width, 255);
        assert.ok(width * 111.195 / zoom(frame, [0, 0], 100).scale >= 2.5 - 1e-6);
      }
      mapped += points.length;
    }
    const near = a.filings.flatMap(f => f.active_links).filter(l => l.type === 'near_site' || l.near_site);
    assert.equal(detail.split('<div class="caution">Within 150 meters. This can be the same site.</div>').length - 1, near.length);
    nearby += near.length;
    assert.equal((detail.match(/data-locate=/g) ?? []).length, points.length);
    for (const p of points) assert.ok(/^[FENP]\d+$/.test(p.label));
    if (a.class === 'concession') assert.match(detail, /Concession or venue/);
    if (mapPoints(a, model.records).points.length) assert.match(detail, /Fit group[\s\S]+Whole city[\s\S]+data-mark/);
    checkCopy(detail, a.cid, filed);
    total++;
  }
  for (const n of [7, 30, 90]) assert.equal(queues(view, { days: n }).lead.length, view.counts['new_' + n + 'd']);
  console.log('PASS', label, total, 'details,', rows.length, 'export rows, copy and filter counts');
  console.log('PASS', label, view.review.length, 'review reasons,', mapped, 'mapped locations,', nearby, 'nearby links');
  console.log('PASS', label, filled, 'filled and', hollow, 'hollow marks agree with engine groups');
  return view;
}

const snapshot = checkModel(mock, 'sample');
assert.throws(() => checkCopy('<p>Confirmed by rep</p>', 'prose'), /prose copy/);
assert.throws(() => checkCopy('<p>Sample-Group</p>', 'prose', ['Sample-Cafe']), /prose copy/);
assert.equal(display('Space #56SC-2'), 'Space #56SC-2');
const lead = snapshot.leads[0], review = snapshot.review[0];
const css = read('./styles.css');
const longName = 'Sample'.repeat(15);
assert.equal(longName.length, 90);
const longAccount = { ...lead, trade_name: longName, score: 100 };
const longList = String(renderQueue({ ...queues(snapshot, {}), lead: [longAccount] }, 'lead', lead.cid, {}, date));
assert.ok(longList.includes('<strong>' + longName + '</strong><b class="points" aria-label="Score 100">100</b>'));
assert.ok(String(renderDetail(longAccount, mock, [], date)).includes('<h2>' + longName + '</h2>'));
assert.ok(String(renderPreview([{ Name: longName, nextunit_priority: 100 }])).includes('<td>' + longName + '</td><td></td><td>100</td>'));
assert.ok(/\.points\s*\{[^}]*flex:\s*0 0 3ch;[^}]*white-space:\s*nowrap/.test(css), 'List score must reserve three digits without wrapping');
assert.ok(/\.row strong\s*\{[^}]*line-clamp:\s*3/.test(css), 'Clamp list names to three lines');
assert.ok(css.includes('table-layout: fixed'), 'Preview columns must be independent of name length');
console.log('PASS 90 character name in list, detail and export with three digit score');
assert.equal(queues(snapshot, { class: 'group', tier: 'verified' }).lead.length, 1);
const boundary = structuredClone(snapshot);
boundary.leads[0].newest.date = '2026-12-06';
assert.equal(queues(boundary, { days: 7 }).lead.length, 0, 'Seven day window excludes day eight');
const filing = lead.filings[0];
const change = (a, action) => ({ cid: a.cid, at: new Date().toISOString(), ...action });
const removed = filing.active_links.map(l => change(lead, { type: 'reject_link', lid: l.lid, reason: 'Different operator' }));
const edits = { text: 'Keep my <draft>' };
const first = transition(mock, engine, lead, removed.slice(0, 1), {}, edits);
assert.equal(first.next.existing_count, 1);
assert.ok(first.message.includes('Removed ' + mock.records[filing.active_links[0].to].address + ' from this account.'), first.message);
assert.match(first.message, /Score changed/);
assert.match(first.message, /Removed 1 draft claim\./);
const restored = transition(mock, engine, first.next, [], {}, first.edits, lead.cid);
assert.match(restored.message, /Restored 1 draft claim\./);
assert.doesNotMatch(restored.message, /Removed/);
assert.doesNotMatch(transition(mock, engine, lead, [], {}).message, /draft claim/);
const revised = structuredClone(lead);
revised.draft.claims[1].text += ' Nearby record.';
assert.match(transition(mock, engine, revised, [], {}, undefined, lead.cid).message, /Restored 1 draft claim/);
assert.deepEqual(restored.view, snapshot);
console.log('PASS', first.message, restored.message);
assert.equal(first.edits.older[0], edits.text);
const otherUndo = transition(mock, engine, review, [], {});
assert.equal(otherUndo.next.cid, review.cid);
const archived = reconcileDraft(first.next, otherUndo.view.leads[0], edits);
assert.deepEqual(archived.older, [edits.text]);
assert.equal(archived.text, undefined);
console.log('PASS other account after global undo, archived drafts', archived.older.length);
assert.match(String(renderDetail(first.next, mock, removed.slice(0, 1), date, first.edits)), /Keep my &lt;draft&gt;/);
const last = transition(mock, engine, first.next, removed, { days: 7 }, first.edits);
assert.equal(last.next.state, 'rejected');
assert.match(transition(mock, engine, last.next, [], {}, undefined, lead.cid).message, /Restored 3 draft claims\./);
assert.equal(last.next.cid, lead.cid);
assert.equal(last.filters.days, '');
assert.match(last.message, /moved to Rejected/);
assert.equal(engine.hubspotRows(last.view, {}).length, 0);
assert.equal(String(renderDetail(last.next, mock, removed, date, last.edits)).match(/data-undo/g).length, 2);
for (const [a, action, state] of [
  [lead, { type: 'reject_filing', fid: filing.fid, reason: 'Different account' }, 'rejected'],
  [review, { type: 'reject_account', reason: 'Unrelated records' }, 'rejected'],
  [review, { type: 'confirm_account' }, 'lead']
]) {
  const corrections = [change(a, action)];
  const result = transition(mock, engine, a, corrections, {});
  assert.equal(result.next.state, state);
  assert.equal(result.next.cid, a.cid);
  const page = String(renderDetail(result.next, mock, corrections, date));
  if (action.type === 'confirm_account') {
    assert.equal(result.message, a.trade_name + ' moved to Leads as Confirmed by rep.');
    console.log('PASS', result.message);
    const unchanged = transition(mock, { derive: () => snapshot }, a, corrections, {});
    assert.equal(unchanged.message, a.trade_name + ' remains in Needs review. ' + a.state_reason);
    assert.equal(page.split('Confirmed by rep').length - 1, 4, 'Header, history, map and evidence show the rep decision');
    assert.ok(String(renderQueue(queues(result.view, {}), 'lead', a.cid, {}, date)).includes('Confirmed by rep'));
    assert.ok(String(historyRows(mock, corrections, undefined, result.view.leads)).includes('Confirmed by rep'));
  }
  checkCopy(page, action.type);
  assert.deepEqual(transition(mock, engine, result.next, [], {}).view, snapshot);
}
console.log('PASS corrections, selection, draft recovery, undo and export removal');

const attack = '<img src=x onerror=alert(1)>';
const hostile = structuredClone(lead);
hostile.trade_name = attack;
hostile.why_now.source_url = 'javascript:alert(1)';
hostile.brief[0].source_url = ['https:', '', 'data.ny.gov.invalid', 'x'].join('/');
hostile.draft.body = '</textarea>' + attack;
const markup = [renderQueue({ lead: [hostile], review: [], rejected: [] }, 'lead', '', {}, date),
  renderDetail(hostile, mock, [], date), renderPreview([{ Name: attack }])].join('');
assert.equal(markup.split('&lt;img src=x onerror=alert(1)&gt;').length, 5);
assert.doesNotMatch(markup, /<img/i);
assert.match(markup, /javascript:alert/);
for (const [, url, attrs] of markup.matchAll(/<a href="([^"]+)"([^>]*)>/g)) {
  assert.ok(['data.ny.gov', 'data.cityofnewyork.us'].includes(new URL(url).host));
  assert.ok(attrs.includes('target="_blank"') && attrs.includes('rel="noopener noreferrer"'));
}
assert.ok(markup.includes('<a href='));
assert.equal(project(null, null), null);
const point = project(-74, 40.72);
const frame = fit([point], 320, 255);
assert.equal(frame.x, 160);
assert.equal(frame.y, 127.5);
assert.ok(Number.isFinite(frame.scale));
const closer = zoom(frame, [160, 127.5], 2);
assert.ok(320 * 111.195 / frame.scale >= 2.5 - 1e-6);
assert.equal(closer.scale, frame.scale);
assert.equal(zoom(frame, [160, 127.5], 0.5).scale, frame.scale / 2);
assert.equal(closer.x, frame.x);
console.log('PASS escaped data, source restrictions and map math');

const venue = structuredClone(lead);
venue.class = 'concession';
const venueList = String(renderQueue({ ...queues(snapshot, {}), lead: [venue] }, 'lead', venue.cid, {}, date));
assert.equal(venueList.match(/Concession or venue/g)?.length, 2);
assert.ok(venueList.includes('row quiet'));
assert.ok(String(renderQueue(queues(snapshot, {}), 'review', review.cid, {}, date)).includes('badge name_only'));
const link = venue.filings[0].active_links[0];
const venuePage = () => String(renderDetail(venue, mock, [], date));
venue.filings[0].class = 'group';
assert.match(venuePage(), /<summary>F1[^<]*Group/);
venue.filings[0].class = '<unfamiliar>';
assert.ok(!venuePage().includes('<unfamiliar>'));
delete venue.filings[0].class;
const caution = 'Within 150 meters. This can be the same site.';
link.near_site = true;
assert.ok(venuePage().includes(caution));
link.near_site = false;
link.type = 'near_site';
assert.ok(venuePage().includes(caution));
link.type = '<unknown>';
assert.ok(venuePage().includes('&lt;unknown&gt;'));
assert.ok(!venuePage().includes(caution));
const mixedReview = structuredClone(venue);
mixedReview.state = 'review';
mixedReview.filings.push({ ...mixedReview.filings[0], active_links: [{ ...link, type: 'near_site' }] });
assert.doesNotMatch(String(renderDetail(mixedReview, mock, [], date)), /data-correct="confirm_account" disabled/);
console.log('PASS venue labels, nearby site type and flag, unknown type escaped');

const split = structuredClone(lead);
const [counted, weak] = split.filings[0].active_links;
split.existing = [{ rid: counted.to, link_type: counted.type, lid: counted.lid }];
split.existing_count = 1;
for (const type of ['same_name_city', 'same_trade_name', 'near_site']) {
  weak.type = type;
  const page = String(renderDetail(split, mock, [], date));
  const { points } = mapPoints(split, mock.records);
  assert.equal(points.length, 3, 'Uncounted location missing on map');
  assert.equal(points.filter(p => p.kind === 'counted').length, 1);
  assert.equal(points.filter(p => p.kind === (type === 'near_site' ? 'nearby' : 'name')).length, 1);
  assert.equal(page.split('class="mark uncounted"').length - 1, 1);
  assert.ok(page.includes('Not counted'));
}
console.log('PASS map separates counted, name and nearby locations');
const incomplete = structuredClone(split);
delete incomplete.filings[0].active_links;
assert.match(String(renderDetail(incomplete, mock, [], date)), /Some location evidence is unavailable/);
const missingRecord = structuredClone(mock);
delete missingRecord.records[weak.to];
assert.match(String(renderDetail(split, missingRecord, [], date)), /Record unavailable/);
console.log('PASS missing evidence and unavailable record fallbacks');

if (existsSync(file('../data/out/model.json'))) {
  const model = JSON.parse(read('../data/out/model.json'));
  const live = checkModel(model, 'snapshot');
  for (const a of live.review) {
    const decision = change(a, { type: 'confirm_account' });
    const { next, message } = transition(model, engine, a, [decision], {});
    assert.ok(next?.rep_confirmed && next.state === 'lead', a.cid + ' confirmation did not reach Leads');
    assert.ok(message.startsWith(a.trade_name + ' moved to Leads as Confirmed by rep.'), message);
    const undo = transition(model, engine, next, [], {}, undefined, a.cid);
    assert.deepEqual(undo.next, a);
    assert.ok(undo.message.startsWith(a.trade_name + ' moved to Needs review.'), undo.message);
  }
  console.log('PASS', live.review.length, 'individual review confirmations, live messages and undos');
  const diner = live.leads.find(x => /Carnegie Diner/i.test(x.trade_name));
  if (diner?.class === 'group' && diner.filings.some(f => /JFK/i.test(f.address))) {
    const details = String(renderDetail(diner, model, [], date));
    const headings = details.match(/<summary>F\d+[^<]*/g);
    const venueHeadings = headings.filter(s => s.includes('Concession or venue'));
    assert.equal(venueHeadings.length, 1);
    assert.match(venueHeadings[0], /JFK/);
    console.log('PASS', diner.trade_name, venueHeadings.length, 'venue among', headings.length, 'filings');
  }
  const shared = live.leads.find(x => /Miznon/i.test(x.trade_name));
  if (shared) {
    const matches = shared.filings.flatMap(f => f.active_links);
    const link = matches.find(l => matches.some(k => k.to === l.to && k.lid !== l.lid));
    assert.ok(link, 'Expected a shared location');
    const correction = change(shared, { type: 'reject_link', lid: link.lid, reason: 'Different operator' });
    const updated = transition(model, engine, shared, [correction], {});
    assert.ok(updated.message.includes('Removed ' + display(model.records[link.to].address) + ' from this account.'));
    assert.ok(updated.next.filings.every(f => f.active_links.every(l => l.to !== link.to)));
    assert.ok(mapPoints(updated.next, model.records).points.every(p => p.r.rid !== link.to));
    const restored = transition(model, engine, updated.next, [], {}, undefined, shared.cid);
    assert.deepEqual(restored.view, live);
    assert.doesNotMatch(restored.message, /from this account/);
    console.log('PASS', updated.message, 'Undo restored all filings.');
  }
  const pair = live.leads.find(x => x.existing_count === 2 && x.filings.length === 1 && x.filings[0].active_links.length === 2);
  if (pair) {
    const lid = pair.filings[0].active_links[0].lid;
    const reduced = transition(model, engine, pair, [change(pair, { type: 'reject_link', lid, reason: 'Different operator' })], {});
    const undo = transition(model, engine, reduced.next, [], {}, undefined, pair.cid);
    assert.match(reduced.message, /Removed 1 draft claim/);
    assert.match(undo.message, /Restored 1 draft claim/);
    assert.doesNotMatch(undo.message, /Removed/);
    console.log('PASS', reduced.message, undo.message);
  }
  const a = live.leads.find(x => x.filings.length === 1 && x.existing_count === 1);
  const b = live.review.find(x => x.tier === 'name_only' && x.newest.date);
  for (const [account, action, expected] of [
    [a, a && { type: 'reject_link', lid: a.filings[0].active_links[0].lid, reason: 'Different operator' }, 'rejected'],
    [b, { type: 'confirm_account' }, 'lead']
  ]) {
    if (!account) continue;
    const corrections = [change(account, action)];
    const updated = transition(model, engine, account, corrections, {}, edits);
    assert.equal(updated.next.cid, account.cid);
    assert.equal(updated.next.state, expected);
    assert.equal(engine.hubspotRows(updated.view, {}).some(r => r.nextunit_key === account.cid), expected === 'lead');
    checkCopy(String(renderDetail(updated.next, model, corrections, date, updated.edits)), account.cid);
    assert.deepEqual(transition(model, engine, updated.next, [], {}).view, live);
    console.log('PASS snapshot', account.cid, action.type, 'to', expected, 'and undo');
  }
}
else console.log('SKIP snapshot unavailable');
