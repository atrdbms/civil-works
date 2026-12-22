/* Finds the latitude and longitude of a photo:
     1. from the location stored inside the photo file (EXIF), or
     2. from the text printed on the picture by GPS camera apps (NoteCam, GPS Map Camera…).
   The text reader (Tesseract, Apache-2.0) is served from assets/ocr/ and is only loaded when a photo needs it,
   so it also works without internet once the ATR-DBMS app has saved this site on the phone.
   area = [south, west, north, east] of the reserve, helps with small or blurred text (optional)
   PhotoLocation.read(file, area) -> {lat, lng, from: 'file' | 'text', sure} or null */
window.PhotoLocation = (() => {
  const DIR = 'assets/ocr/';

  async function fromExif(file) {
    try {
      const v = new DataView(await file.slice(0, 262144).arrayBuffer());
      if (v.getUint16(0) !== 0xFFD8) return null;
      let o = 2;
      while (o + 4 < v.byteLength) {
        const marker = v.getUint16(o), len = v.getUint16(o + 2);
        if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
          const t = o + 10, le = v.getUint16(t) === 0x4949;
          const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
          const ifd0 = t + u32(t + 4);
          let gps = 0;
          for (let i = 0, n = u16(ifd0); i < n; i++) { const e = ifd0 + 2 + i * 12; if (u16(e) === 0x8825) gps = t + u32(e + 8); }
          if (!gps) return null;
          const g = {};
          for (let i = 0, n = u16(gps); i < n; i++) {
            const e = gps + 2 + i * 12, tag = u16(e);
            if (tag === 1 || tag === 3) g[tag] = String.fromCharCode(v.getUint8(e + 8));
            if (tag === 2 || tag === 4) { const p = t + u32(e + 8), r = k => u32(p + k * 8) / (u32(p + k * 8 + 4) || 1); g[tag] = r(0) + r(1) / 60 + r(2) / 3600; }
          }
          if (!g[2] || !g[4]) return null;
          return [g[1] === 'S' ? -g[2] : g[2], g[3] === 'W' ? -g[4] : g[4]];
        }
        if ((marker & 0xFF00) !== 0xFF00) break;
        o += 2 + len;
      }
    } catch (e) { /* damaged or cut-off EXIF: treat as no location */ }
    return null;
  }

  // Latitude and longitude in the text read from a photo; only values in and around India are accepted
  function parse(raw) {
    const t = String(raw || '').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"')
      .replace(/(\d)\s*[,·:;]\s*(\d{4,})/g, '$1.$2').replace(/(\d)\s*\.\s*(\d{3,})/g, '$1.$2');
    const ok = (a, b) => a >= 6 && a <= 37 && b >= 68 && b <= 98 ? [a, b] : null;
    let r;
    // Latitude: 16.17808  Longitude: 78.538888 (the decimal point is sometimes missed by the reader)
    const num = s => s.includes('.') ? +s : +(s.slice(0, 2) + '.' + s.slice(2));
    const la = t.match(/\bla[tf][a-z]*\W{0,4}(\d{2}\.\d{3,}|\d{6,9})/i), lo = t.match(/\b[l1I|][o0]n[gq][a-z]*\W{0,4}(\d{2}\.\d{3,}|\d{6,9})/i);
    if (la && lo && (r = ok(num(la[1]), num(lo[1])))) return r;
    // 16°26'50.9"N 79°09'41.3"E
    const pair = list => { const n = list.find(d => d.h === 'N'), e = list.find(d => d.h === 'E'); return n && e ? ok(n.v, e.v) : null; };
    if ((r = pair([...t.matchAll(/(\d{1,3})\s*[°º*o]\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["″]|'')?\s*([NE])/gi)].map(m => ({ v: +m[1] + m[2] / 60 + m[3] / 3600, h: m[4].toUpperCase() }))))) return r;
    // 16°26.848'N 79°09.688'E
    if ((r = pair([...t.matchAll(/(\d{1,3})\s*[°º*o]\s*(\d{1,2}\.\d+)\s*['′]?\s*([NE])/gi)].map(m => ({ v: +m[1] + m[2] / 60, h: m[3].toUpperCase() }))))) return r;
    // 16.44747, 79.16115
    const nums = [...t.matchAll(/\d{1,3}\.\d{4,}/g)].map(m => +m[0]);
    for (let i = 0; i + 1 < nums.length; i++) if ((r = ok(nums[i], nums[i + 1]))) return r;
    return null;
  }

  let loading = null;
  function reader() {
    // files are fetched by the page and handed to the worker, so the app's saved copies are used when offline
    const get = (name, as) => fetch(DIR + name).then(r => { if (!r.ok) throw new Error('could not load ' + name); return r[as](); });
    return loading ||= (async () => {
      if (!window.Tesseract) await new Promise((ok, no) => {
        const s = document.createElement('script'); s.src = DIR + 'tesseract.min.js'; s.onload = ok;
        s.onerror = () => { s.remove(); no(new Error('could not load the text reader')); }; document.head.appendChild(s);
      });
      const [worker, core, eng] = await Promise.all([get('worker.min.js', 'blob'), get('tesseract-core-simd-lstm.wasm.js', 'blob'), get('eng.traineddata.gz', 'blob')]);
      const js = b => URL.createObjectURL(new Blob([b], { type: 'text/javascript' }));
      // Tesseract adds its own file names to these addresses; after a "#" they are ignored
      return new Promise((ok, no) => Tesseract.createWorker('eng', 1, { workerPath: js(worker), workerBlobURL: false,
        corePath: js(core) + '#.js', langPath: URL.createObjectURL(eng) + '#', cacheMethod: 'none',
        errorHandler: e => no(new Error('the text reader could not start: ' + e)) }).then(ok, no));
    })().catch(e => { loading = null; throw e; });
  }

  async function open(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* older browsers */ }
    const url = URL.createObjectURL(file);
    try { const i = new Image(); i.src = url; await i.decode(); return i; } finally { URL.revokeObjectURL(url); }
  }

  // Screenshots of photos have black bars above and below: returns the part [top, bottom] that holds the picture
  function picturePart(img) {
    const c = document.createElement('canvas'); c.width = 32; c.height = 200;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 32, 200);
    const d = x.getImageData(0, 0, 32, 200).data;
    const dark = y => { for (let i = y * 128; i < y * 128 + 128; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) return false; return true; };
    let a = 0, b = 199; while (a < b && dark(a)) a++; while (b > a && dark(b)) b--;
    return b - a < 20 ? [0, 1] : [a / 200, (b + 1) / 200];
  }

  // Cuts a part of the photo, enlarges it and turns it grey, or black text on white ("light": the text is white)
  function cut(img, part, [x0, y0, x1, y1], width, mode) {
    const W = img.width, H = img.height * (part[1] - part[0]), top = img.height * part[0];
    const c = document.createElement('canvas'), sw = (x1 - x0) * W, sh = (y1 - y0) * H;
    c.width = width; c.height = Math.round(sh * width / sw);
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
    x.drawImage(img, x0 * W, top + y0 * H, sw, sh, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const g = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
      a[i] = a[i + 1] = a[i + 2] = mode === 'light' ? (g > 190 ? 0 : 255) : g;
    }
    x.putImageData(d, 0, 0);
    return c;
  }

  // Every latitude and longitude that could be on the picture. Inside the reserve (area) the labels are not needed
  // and a missing or misread decimal point is accepted, because small printed text is often read badly.
  function candidates(text, area) {
    const p = parse(text), out = { lat: new Set(p ? [p[0].toFixed(6)] : []), lng: new Set(p ? [p[1].toFixed(6)] : []) };
    if (area) for (const m of text.matchAll(/(?<!\d)(\d\d)[ .,:;']{0,2}(\d[\d ]{3,6}\d)(?!\d)/g)) {
      const v = +(m[1] + '.' + m[2].replace(/ /g, ''));
      if (v >= area[0] && v <= area[2]) out.lat.add(v.toFixed(6));
      if (v >= area[1] && v <= area[3]) out.lng.add(v.toFixed(6));
    }
    return out;
  }

  // [part of the picture as left, top, right, bottom], width in pixels to enlarge it to, colours, page layout, digits only
  const CORNER = [0, .78, .24, 1], LEFT = [0, .72, .4, 1], BOTTOM = [0, .6, 1, 1], TOP = [0, 0, 1, .35];
  const TRIES = [
    [CORNER, 900, 'grey', '6', true], [CORNER, 600, 'grey', '6'], [[0, .6, .5, 1], 1600, 'grey', '11'], [LEFT, 1000, 'grey', '6', true],
    [CORNER, 900, 'grey', '6'], [CORNER, 450, 'grey', '6', true], [BOTTOM, 2000, 'light', '11'], [BOTTOM, 2000, 'grey', '11'],
    [[.5, .6, 1, 1], 1400, 'grey', '11'], [[0, 0, .6, .12], 1400, 'light', '6'], [TOP, 2000, 'light', '11'], [TOP, 2000, 'grey', '11'],
  ];

  // Reads the picture in several ways and takes the latitude and longitude that were read most often.
  // sure = both were read the same way at least three times and clearly more often than anything else
  async function fromText(file, area) {
    const img = await open(file), w = await reader(), part = picturePart(img), votes = { lat: {}, lng: {} };
    const inside = (k, v) => !area || (k === 'lat' ? v >= area[0] && v <= area[2] : v >= area[1] && v <= area[3]);
    const top = k => {   // a value outside the reserve is used only when none inside it was read
      // a reading that lost its last digits (78.621 for 78.621346) counts for the longer one
      const seen = Object.keys(votes[k]), n = {};
      for (const v of seen) {
        const short = v.replace(/0+$/, ''), full = seen.filter(o => o !== v && o.startsWith(short)).sort((x, y) => votes[k][y] - votes[k][x])[0] || v;
        n[full] = (n[full] || 0) + votes[k][v];
      }
      const all = Object.entries(n).sort((x, y) => y[1] - x[1]), near = all.filter(([v]) => inside(k, +v));
      const [a, b] = near.length ? near : all;
      return a && { v: +a[0], sure: a[1] >= 3 && a[1] >= 2 * (b ? b[1] : 0) };
    };
    let lat, lng;
    for (const [box, width, mode, layout, digits] of TRIES) {
      await w.setParameters({ tessedit_pageseg_mode: layout, tessedit_char_whitelist: digits ? '0123456789.' : '' });
      const c = candidates((await w.recognize(cut(img, part, box, width, mode))).data.text, area);
      for (const k of ['lat', 'lng']) for (const v of c[k]) votes[k][v] = (votes[k][v] || 0) + 1;
      lat = top('lat'); lng = top('lng');
      if (lat && lng && lat.sure && lng.sure) break;
    }
    return lat && lng ? { lat: lat.v, lng: lng.v, from: 'text', sure: lat.sure && lng.sure } : null;
  }

  async function read(file, area) {
    const e = await fromExif(file);
    return e ? { lat: e[0], lng: e[1], from: 'file', sure: true } : fromText(file, area);
  }
  return { read, fromExif, fromText, parse };
})();
