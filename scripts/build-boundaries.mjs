// Converts the beat and compartment boundary KMLs in kml/source/ into compact
// GeoJSON for the map: keeps only the useful attributes, rounds coordinates to
// 5 decimals (about 1 m) and drops points closer than ~3 m to the line
// (Douglas-Peucker), so the page loads fast without visibly changing the lines.
// Run: node scripts/build-boundaries.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { kml as kmlToGeo } from '@tmcw/togeojson';

const TOL = 0.00003; // degrees, about 3 m

function simplify(pts) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); const [x1, y1] = pts[a], [x2, y2] = pts[b];
    const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i];
      let t = L2 ? ((x - x1) * dx + (y - y1) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const ex = x - (x1 + t * dx), ey = y - (y1 + t * dy), d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (mi > 0 && md > TOL * TOL) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : pts;
}
const r = v => Math.round(v * 1e5) / 1e5;
function ring(c) {
  const p = []; for (const [x, y] of c) { const q = [r(x), r(y)]; const l = p[p.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) p.push(q); }
  return simplify(p);
}
function polys(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates.map(ring)];
  if (g.type === 'MultiPolygon') return g.coordinates.map(p => p.map(ring));
  if (g.type === 'GeometryCollection') return g.geometries.flatMap(polys);
  return [];
}
const clean = v => (v == null ? '' : String(v).trim());

function build(src, out, pick) {
  const geo = kmlToGeo(new DOMParser().parseFromString(readFileSync(src, 'utf8'), 'text/xml'));
  let skipped = 0;
  const features = geo.features.flatMap(f => {
    const P = polys(f.geometry);
    if (!P.length) { skipped++; return []; }
    return [{ type: 'Feature', properties: pick(f.properties || {}),
      geometry: P.length === 1 ? { type: 'Polygon', coordinates: P[0] } : { type: 'MultiPolygon', coordinates: P } }];
  });
  const json = JSON.stringify({ type: 'FeatureCollection', features });
  writeFileSync(out, json);
  console.log(`${out}: ${features.length} features (${skipped} without polygons), ${(json.length / 1024).toFixed(0)} KB`);
}

build('kml/source/beat_layer.kml', 'kml/beats.geojson', p => ({
  beat: clean(p.BEAT || p.name), section: clean(p.SECTION), range: clean(p.RANGE), division: clean(p.DIVISION),
  areaHa: Number(p.AREA_HA_BE) || 0,
}));
build('kml/source/compartment_layer.kml', 'kml/compartments.geojson', p => ({
  comp: clean(p.COMP_NEW || p.name), block: clean(p.BLOCK), beat: clean(p.BEAT), section: clean(p.SECTION),
  range: clean(p.RANGE), division: clean(p.DIVISION), areaHa: Number(p.AREA_HA_BE) || 0, remarks: clean(p.REMARKS),
}));
