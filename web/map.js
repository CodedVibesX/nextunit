const aspect = Math.cos(40.72 * Math.PI / 180);
const kmPerDegree = 111.195;
const minWidthKm = 2.5;
// Approximate text anchors, in longitude and latitude, for orientation only.
export const boroughs = [
  ['Manhattan', -73.979, 40.774],
  ['Brooklyn', -73.958, 40.642],
  ['Queens', -73.824, 40.73],
  ['Bronx', -73.868, 40.856],
  ['Staten Island', -74.141, 40.58]
];
export function project(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return [(lon + 74) * aspect, 40.72 - lat];
}

export const nearby = link => link.type === 'near_site' || link.near_site === true;

// A single record can be linked from several filings. Give it only one mark.
export function locationGroups(a) {
  const counted = new Set((a.existing ?? []).map(e => e.rid));
  const strong = new Set(counted), name = new Set(), near = new Set();
  for (const f of a.filings) {
    for (const link of f.active_links ?? []) {
      if (!link.to) continue;
      if (nearby(link)) near.add(link.to);
      else if (link.type === 'same_licensee' || (a.tier === 'probable' && link.type === 'same_trade_name_pattern')) strong.add(link.to);
      else name.add(link.to);
    }
  }
  // The engine can merge several strong records into one counted address.
  for (const rid of strong) { name.delete(rid); near.delete(rid); }
  for (const rid of name) near.delete(rid);
  return { counted, name, nearby: near };
}

export function mapPoints(a, records) {
  const points = [];
  let missing = 0;
  function add(r, location, label, kind) {
    if (!r || !location) { missing++; return; }
    const xy = project(location.lon, location.lat) ?? project(r.lon, r.lat);
    if (xy) points.push({ xy, r, label, kind });
    else missing++;
  }
  a.filings.forEach((f, i) => add(records[f.signals?.[0]], f, 'F' + (i + 1), 'filing'));
  const groups = locationGroups(a);
  for (const [kind, prefix] of [['counted', 'E'], ['name', 'N'], ['nearby', 'P']]) {
    let i = 0;
    for (const rid of groups[kind]) add(records[rid], records[rid], prefix + (++i), kind);
  }
  return { points, missing, groups };
}

export function fit(coords, width, height) {
  const xs = coords.map(p => p[0]), ys = coords.map(p => p[1]);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const maxScale = Math.max(1, width) * kmPerDegree / minWidthKm;
  const scale = Math.min(maxScale, Math.max(1, width - 112) / (right - left),
    Math.max(1, height - 80) / (bottom - top));
  return { x: width / 2 - (left + right) / 2 * scale, y: height / 2 - (top + bottom) / 2 * scale, scale, maxScale };
}

export function zoom(view, [x, y], factor) {
  const scale = Math.min(view.maxScale, Math.max(40, view.scale * factor));
  return { scale, maxScale: view.maxScale, x: x + (view.x - x) * scale / view.scale, y: y + (view.y - y) * scale / view.scale };
}

export function mountMap(root, a, model) {
  const map = root.querySelector('#map');
  if (!map) return;
  const canvas = map.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const marks = [...map.querySelectorAll('.mark')];
  const cards = [...root.querySelector('.cards').children];
  const locations = [...root.querySelectorAll('[data-locate]')];
  const names = [...map.querySelectorAll('.borough')];
  const anchors = boroughs.map(([, lon, lat]) => project(lon, lat));
  const group = mapPoints(a, model.records).points.map(p => p.xy);
  const dots = model.basemap.map(([x, y]) => project(x, y)).filter(Boolean);
  let view, width, height, city = false;

  function draw() {
    const { x, y, scale } = view;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(map).color;
    const radius = Math.max(1.5, Math.min(4, scale / 1100));
    for (const [u, v] of dots) {
      const px = x + u * scale, py = y + v * scale;
      if (px >= 0 && px < width && py >= 0 && py < height) ctx.fillRect(px, py, radius, radius);
    }
    anchors.forEach(([u, v], i) => {
      names[i].style.left = (x + u * scale) + 'px';
      names[i].style.top = (y + v * scale) + 'px';
    });
    group.forEach(([u, v], i) => {
      const px = x + u * scale, py = y + v * scale;
      marks[i].style.left = px + 'px';
      marks[i].style.top = py + 'px';
      marks[i].style.setProperty('--tipOffset', Math.max(84 - px, Math.min(0, width - 84 - px)) + 'px');
      marks[i].classList.toggle('below', py < 54);
    });
  }
  function reset(all) {
    city = all;
    width = map.clientWidth;
    height = map.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    view = fit(city ? dots.concat(group, anchors) : group, width, height);
    draw();
  }
  function choose(i) {
    marks.forEach((mark, j) => {
      mark.setAttribute('aria-pressed', String(i === j));
      locations[j].setAttribute('aria-pressed', String(i === j));
      cards[j].hidden = j !== i;
    });
    const [u, v] = group[i];
    const x = view.x + u * view.scale, y = view.y + v * view.scale;
    if (x < 20 || x > width - 48 || y < 20 || y > height - 20) {
      view.x += width / 2 - x;
      view.y += height / 2 - y;
      draw();
    }
  }
  root.querySelector('#fit').onclick = () => reset(false);
  root.querySelector('#city').onclick = () => reset(true);
  function scaleAt(point, factor) {
    view = zoom(view, point, factor);
    draw();
  }
  root.querySelector('#plus').onclick = () => scaleAt([width / 2, height / 2], 1.6);
  root.querySelector('#minus').onclick = () => scaleAt([width / 2, height / 2], 1 / 1.6);
  function position(e) {
    const rect = map.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }
  map.addEventListener('wheel', e => {
    e.preventDefault();
    scaleAt(position(e), Math.exp(-Math.sign(e.deltaY) * .17));
  }, { passive: false });

  const pointers = new Map();
  let moved = false;
  function gesture() {
    const [[x, y], [u, v] = [x, y]] = pointers.values();
    return { center: [(x + u) / 2, (y + v) / 2], span: Math.max(1, Math.hypot(u - x, v - y)) };
  }
  map.onpointerdown = e => {
    if (e.target.closest('.zoom') || e.button !== 0) return;
    moved = pointers.size > 0;
    pointers.set(e.pointerId, position(e));
    e.target.setPointerCapture(e.pointerId);
  };
  map.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return;
    const from = gesture();
    const pt = position(e);
    if (!moved && Math.hypot(pt[0] - from.center[0], pt[1] - from.center[1]) < 4) return;
    moved = true;
    pointers.set(e.pointerId, pt);
    const to = gesture();
    view = zoom(view, from.center, to.span / from.span);
    view.x += to.center[0] - from.center[0];
    view.y += to.center[1] - from.center[1];
    draw();
  };
  map.onpointerup = map.onpointercancel = map.onlostpointercapture = e => pointers.delete(e.pointerId);
  marks.forEach((mark, i) => {
    locations[i].onclick = () => choose(i);
    mark.onclick = e => { if (!moved || !e.detail) choose(i); };
    mark.onfocus = () => { if (!pointers.size) choose(i); };
  });
  reset(false);
  const observer = new ResizeObserver(() => {
    if (map.clientWidth !== width || map.clientHeight !== height) reset(city);
  });
  observer.observe(map);
  const mode = matchMedia('(prefers-color-scheme: dark)');
  mode.addEventListener('change', draw);
  return () => {
    observer.disconnect();
    mode.removeEventListener('change', draw);
  };
}
