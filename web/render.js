import { mapPoints, boroughs, locationGroups, nearby } from './map.js';
import { classify } from '../engine/lists.js';
import { FORBIDDEN_WORDS, otherPlaces } from '../engine/text.js';
import { display } from '../engine/normalize.js';
export { display };

// Only literal template fragments are trusted. Every interpolation goes through this boundary.
class Markup {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(value) {
  if (value instanceof Markup) return value.value;
  if (Array.isArray(value)) return value.map(escape).join('');
  return String(value ?? '').replace(/[&<>"']/g, c => entities[c]);
}
function html(strings, ...values) {
  return new Markup(strings.reduce((s, part, i) => s + escape(values[i - 1]) + part));
}

const tiers = { verified: 'Same licensee on two state records', probable: 'Same trade name, related company names', name_only: 'Name match only' };
const classes = { group: 'Group', franchise: 'Franchise', national_chain: 'National chain', concession: 'Concession or venue' };
const className = key => Object.hasOwn(classes, key) ? classes[key] : 'Class unavailable';
const links = { same_licensee: 'Same licensee', same_trade_name_pattern: 'Related company names', same_trade_name: 'Same trade name', same_name_city: 'Same name on city record' };
export const lists = { lead: 'Leads', review: 'Needs review', rejected: 'Rejected' };
const sourceNames = { sla_pending: 'State application', sla_active: 'State license', dohmh_inspected: 'City inspection', dohmh_uninspected: 'City application' };
const address = r => display([r.address, r.boro, r.zip].filter(Boolean).join(', '));
const tier = a => a.state === 'rejected' ? 'No current match'
  : a.rep_confirmed ? tiers[a.tier] : a.tier_label || tiers[a.tier] || 'Link under review';
const number = n => n.toLocaleString('en-US');
const count = (n, word) => `${number(n)} ${word}${n === 1 ? '' : 's'}`;

function source(url, label) {
  if (typeof url === 'string' && /^https:\/\/(?:data\.ny\.gov|data\.cityofnewyork\.us)\//.test(url)) {
    return html`<a href="${url}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
  }
  return html`${label} ${url}`;
}

function screeningLine(c, model) {
  const { state_food_drink, duplicates_merged, same_address_only, no_link } = c;
  if (!model?.candidates || !model.records ||
      ![state_food_drink, duplicates_merged, same_address_only, no_link].every(Number.isInteger)) return '';
  // Count state applications in the original screen, including accounts later rejected by a rep.
  const pending = new Set();
  for (const account of model.candidates) {
    for (const filing of account.filings) {
      for (const id of filing.signals) {
        const src = model.records[id]?.src;
        if (!src) return '';
        if (src === 'sla_pending') pending.add(id);
      }
    }
  }
  if (pending.size + duplicates_merged + same_address_only + no_link !== state_food_drink) return '';
  return html`<small>${number(state_food_drink)} food and drink applications: ${number(pending.size)} in candidate filings, ${number(duplicates_merged)} merged as duplicates, ${number(same_address_only)} at an address the applicant already has, ${number(no_link)} with no link.</small>`;
}

export function renderCounts(c, model) {
  const metric = (label, value) => html`<div><dt>${label}</dt>
    <dd>${Number.isInteger(value) ? number(value) : 'Unknown'}</dd></div>`;
  return html`<div class="funnel">
    <section><h2>Screened</h2><dl>${metric('State', c.state_applications)}${metric('City', c.city_filings)}</dl></section>
    <section class="excluded"><h2>Set aside</h2><dl>
      ${metric('Duplicates merged', c.duplicates_merged)}${metric('Same address', c.same_address_only)}
      ${metric('Not food service', c.state_not_food)}${metric('No link', c.no_link)}
    </dl></section>
    <section class="candidates"><h2>Candidates</h2><b>${number(c.candidates)}</b> accounts</section>
    <section class="results"><h2>Results</h2><dl>${metric('Leads', c.leads)}
      ${metric('Needs review', c.review)}${metric('Rejected by rep', c.rejected_by_rep)}</dl>
      <small>${c.verified} verified · ${c.probable} probable · ${c.rep_confirmed} by rep</small>
    </section>
  </div>${screeningLine(c, model)}`;
}

export function queues(view, filters) {
  const matches = a => (!filters.tier || a.tier === filters.tier)
    && (!filters.class || a.class === filters.class)
    && (!filters.days || (a.newest?.date_kind === 'received'
      && (Date.parse(view.as_of) - Date.parse(a.newest.date)) / 86400000 < Number(filters.days)));
  return { lead: view.leads.filter(matches), review: view.review.filter(matches), rejected: view.rejected.filter(matches) };
}

function select(key, label, values, filters) {
  return html`<label>${label}<select id="${key}">${Object.entries(values).map(([v, text]) =>
    html`<option value="${v}" ${v === filters[key] ? 'selected' : ''}>${text}</option>`)}</select></label>`;
}

function decisionLabel(a) {
  return html`<span class="repDecision">${a.tier_label}</span>`;
}

const badgeNames = { verified: 'Verified link', probable: 'Probable link', name_only: 'Name match only', nearby: 'Nearby site', rejected: 'Rejected' };
function badge(key) {
  const known = Object.hasOwn(badgeNames, key);
  return html`<span class="badge ${known ? key : 'unknown'}">${known ? badgeNames[key] : 'Check link'}</span>`;
}
function badges(a) {
  const key = a.state === 'rejected' ? 'rejected' : a.tier;
  return html`<span class="strength">${badge(key)}${a.rep_confirmed ? html`<span class="badge rep">${decisionLabel(a)}</span>` : ''}
    ${badgeNames[key] === tier(a) ? '' : html`<span class="explanation">${tier(a)}</span>`}</span>`;
}

export function renderQueue(groups, state, cid, filters, date) {
  return html`<div class="tabs">${Object.entries(lists).map(([key, label]) =>
    html`<button data-list="${key}" aria-pressed="${key === state}">${label} <b>${groups[key].length}</b></button>`)}</div>
    <div class="filters">
      ${select('days', 'Received', { '': 'All dates', 7: '7 days', 30: '30 days', 90: '90 days' }, filters)}
      ${select('tier', 'Tier', { '': 'All tiers', verified: 'Verified', probable: 'Probable', name_only: 'Name only' }, filters)}
      ${select('class', 'Class', { '': 'All classes', ...classes }, filters)}
    </div>
    <div class="rows">${groups[state].map(a => {
      const f = a.filings.find(f => f.signals?.includes(a.newest?.rid)) ?? a.filings[0];
      const quiet = ['national_chain', 'concession'].includes(a.class);
      return html`<button class="row${quiet ? ' quiet' : ''}" data-cid="${a.cid}" aria-current="${a.cid === cid}">
        <span class="line"><strong>${a.trade_name}</strong><b class="points" aria-label="Score ${a.score}">${a.score}</b></span>
        ${badges(a)}
        <small class="rowMeta"><span>${className(a.class)} · ${count(a.existing_count, 'linked location')}</span>
          <span>${a.newest?.date ? html`${a.newest.date_kind === 'window' ? 'By ' : ''}${date(a.newest.date)}` : 'Date unknown'}${f?.boro ? html` · ${f.boro}` : ''}</span></small>
      </button>`;
    })}${groups[state].length ? '' : html`<p>No accounts in this list match your filters.</p>`}</div>`;
}

function recordDate(r, date) {
  const d = r.dates ?? {};
  if (d.received) return `Received ${date(d.received)}`;
  if (d.seen_by) return `${d.seen_after ? 'Seen after ' + date(d.seen_after) + ' and by ' : 'Seen by '}${date(d.seen_by)}`;
  if (d.original_issue) return `Issued ${date(d.original_issue)}`;
  if (d.effective) return `Effective ${date(d.effective)}`;
  if (d.last_inspection) return `Last inspected ${date(d.last_inspection)}`;
  if (d.first_inspection) return `First inspected ${date(d.first_inspection)}`;
  return 'Date unknown';
}

const markLabels = { filing: 'Filing', counted: 'Counted', name: 'Name match', nearby: 'Nearby site' };
const markClasses = { filing: 'ring', counted: 'counted', name: 'uncounted', nearby: 'uncounted' };

function renderMap(a, records, date) {
  const { points, missing, groups } = mapPoints(a, records);
  const extra = Array.isArray(a.existing) && a.filings.every(f => Array.isArray(f.active_links))
    ? otherPlaces(a) : 'Some location evidence is unavailable.';
  return html`<section class="panel geography">
    <div class="line"><h3>Locations</h3>
      ${points.length ? html`<div class="actions"><button id="fit">Fit group</button><button id="city">Whole city</button></div>` : ''}
    </div>
    <p class="locationSummary"><strong>${count(a.existing_count ?? groups.counted.size, 'linked location')}.</strong> ${extra}</p>
    <div class="mapKey">${badges(a)}
    <p class="legend"><span><i></i> ${count(a.filings.length, 'filing')}</span>
      <span><i class="filled"></i> Counted (${groups.counted.size})</span>
      <span><i class="hollow"></i> Not counted (${groups.name.size + groups.nearby.size})</span></p></div>
    ${points.length ? html`<div id="map" role="group" aria-label="Locations. Drag to pan, scroll or pinch to zoom. Select a mark for details.">
      <canvas aria-hidden="true"></canvas>
      ${boroughs.map(([name]) => html`<span class="borough" aria-hidden="true">${name}</span>`)}
      ${points.map(({ r, label, kind }, i) => html`<button class="mark ${markClasses[kind]}" data-mark="${i}"
        aria-pressed="${i === 0}" aria-label="${label} · ${markLabels[kind]} · ${display(r.trade_name)} · ${address(r)}">
        ${kind === 'filing' || kind === 'counted' ? label : ''}
        <span class="tip">${label} · ${display(r.address)}</span></button>`)}
      <div class="zoom"><button id="plus" aria-label="Zoom in">+</button><button id="minus" aria-label="Zoom out">−</button></div>
    </div>
    <div class="cards" aria-live="polite">${points.map(({ r, label, kind }, i) => html`<div ${i ? 'hidden' : ''}>
      <strong>${label} · ${markLabels[kind]} · ${display(r.trade_name)}</strong><br>${address(r)}<br>${r.status} · ${recordDate(r, date)}
    </div>`)}</div>
    <div class="locations" role="group" aria-label="Map locations">
      ${points.map(({ r, label, kind }, i) => html`<button data-locate="${i}" aria-pressed="${i === 0}">
        <b>${label}</b> ${markLabels[kind]} · ${display(r.address)}</button>`)}
    </div>` : ''}
    ${missing ? html`<small>${count(missing, 'location')} without coordinates. See evidence below.</small>` : ''}
  </section>`;
}

function timeline(a, records, date) {
  return html`<section class="panel timeline"><h3>Timeline</h3>
    <ol>${a.timeline.map(t => {
      const d = records[t.rid]?.dates;
      const when = t.date ? date(t.date) : 'Date unknown';
      const text = t.date_kind === 'window'
        ? `Seen ${d?.seen_after ? 'after ' + date(d.seen_after) + ' and ' : ''}by ${d?.seen_by ? date(d.seen_by) : when}`
        : t.date_kind === 'since_at_least' ? 'Since at least ' + when : when;
      return html`<li class="${t.date_kind}"><strong>${text}</strong><br>${t.label}</li>`;
    })}</ol></section>`;
}

const reasons = {
  reject_link: ['Different operator', 'Address mismatch', 'Evidence too weak'],
  reject_filing: ['Different account', 'Duplicate filing', 'Address mismatch'],
  reject_account: ['Unrelated records', 'Outside our focus', 'Evidence too weak']
};
const actionNames = { reject_link: 'Location removed from account', reject_filing: 'Filing rejected', reject_account: 'Account rejected', confirm_account: 'Earlier rep confirmation' };

function reject(type, id, label) {
  return html`<details class="reject"><summary>${label}</summary>
    ${type === 'reject_link' ? html`<small>This removes the location from every filing in this account.</small>` : ''}
    <div class="actions"><label>Reason<select>${reasons[type].map(v => html`<option>${v}</option>`)}</select></label>
    <button data-correct="${type}" data-id="${id}">Apply rejection</button></div></details>`;
}

export function historyRows(model, corrections, cid, accounts = []) {
  const rows = corrections.map((c, index) => {
    if (cid && c.cid !== cid) return '';
    const a = model.candidates.find(a => a.cid === c.cid);
    const f = a?.filings.find(f => f.fid === c.fid || f.links.some(l => l.lid === c.lid));
    const match = f?.links.find(l => l.lid === c.lid);
    const current = accounts.find(item => item.cid === c.cid);
    const decision = c.type === 'confirm_account' && current?.rep_confirmed;
    return html`<div class="line log"><span><strong>${display(current?.trade_name ?? a?.trade_name ?? c.cid)}</strong> · ${decision ? decisionLabel(current) : actionNames[c.type]}
      ${match ? html` · ${display(model.records[match.to]?.address)}` : f ? html` · ${display(f.address)}` : ''}
      ${c.reason ? html` · ${c.reason}` : ''}</span><button data-undo="${index}">Undo</button></div>`;
  }).filter(Boolean).reverse();
  if (!rows.length) return '';
  return cid ? html`<section class="panel"><h3>Corrections</h3>${rows}</section>`
    : html`<details><summary>All corrections (${rows.length})</summary>${rows}</details>`;
}

const restricted = new RegExp('\\b(?:' + FORBIDDEN_WORDS.join('|') + ')\\b', 'i');
function record(r, date) {
  if (!r) return html`<small>Record unavailable</small>`;
  const licensee = display(r.legal_name);
  return html`<div class="record"><strong>${display(r.trade_name)}</strong> · ${address(r)}
    ${licensee && !r.legal_is_person ? html`<div>Licensee · ${restricted.test(licensee) ? 'See the state record for the full name.' : licensee}</div>` : ''}
    <small>${source(r.url, sourceNames[r.src])} · ${r.status} · ${recordDate(r, date)}</small></div>`;
}

function matchRecord(l, records, date) {
  const manager = l.type === 'same_trade_name_pattern' && /named as manager/i.test(l.evidence);
  const type = manager ? 'Named manager' : Object.hasOwn(links, l.type) ? links[l.type] : l.type || 'Other evidence';
  const strength = nearby(l) ? 'nearby' : { same_licensee: 'verified', same_trade_name_pattern: 'probable',
    same_name_city: 'name_only', same_trade_name: 'name_only' }[l.type];
  const km = l.distance_km;
  return html`<div class="match">
    <div class="matchTitle">${badge(strength)}${nearby(l) ? '' : type}${Number.isFinite(km) ? html` · ${km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km'}` : ''}</div>
    ${nearby(l) ? html`<div class="caution">Within 150 meters. This can be the same site.</div>` : ''}
    <div>${l.evidence}</div>${record(records[l.to], date)}${reject('reject_link', l.lid, 'Reject this match')}
  </div>`;
}

function evidence(a, records, date) {
  const groups = locationGroups(a);
  const existing = [...groups.counted].map(id => records[id]).filter(Boolean);
  const sections = [
    ['counted', 'Counted locations'],
    ['name', 'Name matches · Not counted'],
    ['nearby', 'Nearby sites · Not counted']
  ];
  return html`<section class="panel evidence"><div class="sectionTitle"><h3>Evidence</h3>${badges(a)}</div>
    ${a.filings.map((f, i) => {
      const primary = records[f.signals?.[0]];
      // Classify the same primary filing record and account locations as the engine.
      const category = f.class ?? (primary && classify([primary], existing).class);
      const byKind = { counted: [], name: [], nearby: [] };
      for (const l of f.active_links ?? []) {
        const kind = nearby(l) ? 'nearby' : groups.counted.has(l.to) ? 'counted' : 'name';
        byKind[kind].push(l);
      }
      return html`<details class="filing" ${i ? '' : 'open'}>
        <summary>F${i + 1} · ${address(f)}${category && category !== a.class ? html` · ${className(category)}` : ''}</summary>
        ${(f.signals ?? []).map(rid => record(records[rid], date))}
        ${(f.duplicates ?? []).map(rid => html`<div>Merged duplicate${record(records[rid], date)}</div>`)}
        ${reject('reject_filing', f.fid, 'Reject this filing')}
        ${sections.map(([key, label]) => byKind[key].length ? html`<section class="evidenceGroup">
          <h4>${label} (${byKind[key].length})</h4>
          <div class="matches">${byKind[key].map(l => matchRecord(l, records, date))}</div>
        </section>` : '')}
      </details>`;
    })}
  </section>`;
}

export function originalDraft(a) {
  return a.draft?.body ? `Subject: ${a.draft.subject}\n\n${a.draft.body}` : '';
}

function archives(items) {
  return items.map(text => html`<details class="archive"><summary>Earlier edits before evidence changed</summary><pre>${text}</pre></details>`);
}

function breakdown(parts) {
  const ordered = [...parts].sort((a, b) => b.points - a.points || b.max - a.max);
  return html`<details class="scoring" open>
    <summary>Score breakdown <span>The score is a work order, not a probability.</span></summary>
    <dl>${ordered.map(p => html`<div>
      <dt><span>${p.label}</span>
        ${p.max > 0 ? html`<svg viewBox="0 0 100 6" aria-hidden="true">
          <rect width="100" height="6" rx="3" fill="var(--line)"/>
          <rect width="${Math.min(100, Math.max(0, p.points * 100 / p.max))}" height="6" rx="3" fill="currentColor"/>
        </svg>` : ''}
        <b>${p.max > 0 ? html`${p.points} <span>/ ${p.max}</span>` : p.points < 0 ? '−' + Math.abs(p.points) : '0'}</b></dt>
      <dd>${p.why}</dd>
    </div>`)}</dl>
  </details>`;
}

function whyNow(why) {
  // Move an exact repeated date into the citation. Keep unfamiliar timing text intact.
  const received = ` The state received it on ${why.date_text}.`;
  const seen = ` The listing was ${why.date_text}.`;
  const suffix = [received, seen].find(s => why.text.endsWith(s));
  const statement = suffix ? why.text.slice(0, -suffix.length) : why.text;
  return html`<div class="why"><h3>Why now</h3>
    <div class="citation"><p>${statement}</p>
      <small>${source(why.source_url, why.source_name)} · ${suffix === received ? 'Received ' : ''}${why.date_text}</small>
    </div>
    <div class="caveat"><b>What the records do not say</b><span>${why.uncertainty}</span></div>
  </div>`;
}

export function renderDetail(a, model, corrections, date, draft = {}) {
  if (!a) return html`<div class="panel">Choose an account from another list or change the filters.</div>`;
  const why = a.why_now;
  const active = a.state !== 'rejected';
  return html`<section class="panel hero">
    <div class="line headline"><div><div class="sectionTitle"><h2>${a.trade_name}</h2>
      <span class="category">${a.class === 'group' ? 'Restaurant group' : className(a.class)}</span></div>
      ${badges(a)}</div>
      ${active ? html`<div class="score"><span>Priority</span><b>${a.score}</b> / 100</div>` : ''}</div>
    ${a.state === 'review' ? html`<div class="why review"><div class="caveat"><b>Why review</b><span>${a.state_reason || 'Review reason unavailable.'}</span></div>
      <div class="actions decision">
        <button class="primary" data-correct="confirm_account">Confirm this account</button>
        ${reject('reject_account', a.cid, 'Reject this account')}
      </div></div>` : ''}
    ${a.class_reason && a.class_reason !== 'No chain, franchise or concession rule applies.' ? html`<p>${a.class_reason}</p>` : ''}
    ${a.state_reason && !active ? html`<p class="reason">${a.state_reason}</p>` : ''}
    ${active ? html`${whyNow(why)}${breakdown(a.score_parts)}` : ''}
  </section>
  ${historyRows(model, corrections, a.cid, [a])}
  ${active ? html`<div class="context">${renderMap(a, model.records, date)}${timeline(a, model.records, date)}</div>
    ${evidence(a, model.records, date)}
    <section class="panel brief"><h3>Account brief</h3>
      <ol>${a.brief.map(b => html`<li>${b.text}<small>${source(b.source_url, b.source_name)} · ${b.date_text}</small></li>`)}</ol>
      <p><strong>Follow up · ${date(a.follow_up.date)}</strong><br>${a.follow_up.next_step}</p>
    </section>
    <section class="panel draft"><h3><label for="draft">Draft</label></h3>
      <p>Fill in the brackets before copying. Nothing is sent from this page.</p>
      <textarea id="draft" rows="10">${draft.text ?? originalDraft(a)}</textarea>
      <div class="actions"><button class="primary" id="copy">Copy</button><button id="reset">Reset</button>
      <span role="status" id="copyStatus"></span></div>${archives(draft.older ?? [])}</section>`
    : archives(draft.older ?? [])}`;
}

export function renderPreview(rows) {
  const columns = ['Name', 'Street Address', 'nextunit_priority', 'nextunit_key'];
  return html`<strong>${count(rows.length, 'row')}</strong>
    ${rows.length ? html` · Preview of ${Math.min(3, rows.length)}
      <div class="table"><table><thead><tr><th>Company</th><th>Street</th><th>Score</th><th>Key</th></tr></thead>
      <tbody>${rows.slice(0, 3).map(row => html`<tr>${columns.map(key => html`<td>${row[key]}</td>`)}</tr>`)}</tbody></table></div>` : ''}`;
}

export function renderSources(meta, date) {
  return html`<h2>Sources and method</h2><div class="method"><div>
    ${meta.sources.map(s => {
      const time = Date.parse(s.updated_at);
      return html`<p>${source(s.page_url, s.name)} · ${s.publisher}
        <small>${Number.isFinite(time) ? html`Updated ${date(new Date(time).toISOString().slice(0, 10))} at ${new Date(time).toISOString().slice(11, 16)} UTC` : 'Update time unavailable'}</small></p>`;
    })}</div><div>
    <p>Verified here means one thing: the same legal entity appears on two state license records.</p>
    <p>Probable links can come from related company names or a named manager on two records.</p>
    <p>A name match alone needs review. A rep can accept it without changing the evidence tier.</p>
    <p>Phone numbers are left out on purpose. Corrections and the rep field stay in this browser. Draft edits last until reload.</p>
  </div></div>`;
}
