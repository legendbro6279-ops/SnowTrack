// SnowTrack · terrain.js — procedural noise, heightfield and track layout
const Terrain = (() => {
  const hash = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, y, oct, gain) => {
    let s = 0, amp = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += noise(x * f, y * f) * amp; n += amp; amp *= gain; f *= 2.03; }
    return s / n;
  };

  const MAPS = [
    { name: 'Frostpeak Pass', tag: 'Mountain · very rough', amp: 34, freq: 0.011, oct: 6, gain: 0.55, R: 150, wob: 0.22, k1: 3, k2: 7, sky: 0x8fc3dd, bot: 0xe6f3ef, sun: [-60, 45, 30], fog: 0.0055 },
    { name: 'Glacier Flats', tag: 'Plain · fast sweepers', amp: 5, freq: 0.006, oct: 3, gain: 0.45, R: 170, wob: 0.12, k1: 2, k2: 5, sky: 0xb7e3d2, bot: 0xf4fbf8, sun: [40, 60, -20], fog: 0.0035 },
    { name: 'Birchwood Hills', tag: 'Hilly · sharp turns', amp: 16, freq: 0.02, oct: 4, gain: 0.5, R: 130, wob: 0.38, k1: 5, k2: 9, sky: 0xa6d8c0, bot: 0xeef8f2, sun: [-30, 50, -50], fog: 0.0045 }
  ];

  const NS = 320; // track samples

  function create(mi) {
    const m = MAPS[mi];
    const base = (x, z) => (fbm(x * m.freq + 7.3, z * m.freq - 3.1, m.oct, m.gain) - 0.5) * 2 * m.amp;

    // closed loop of control points, smoothed into a track
    const ctrl = [];
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2;
      const r = m.R * (1 + m.wob * Math.sin(a * m.k1) + m.wob * 0.5 * Math.sin(a * m.k2 + 1.3));
      ctrl.push(new THREE.Vector3(r * Math.cos(a), 0, r * Math.sin(a)));
    }
    const pts = new THREE.CatmullRomCurve3(ctrl, true).getSpacedPoints(NS);
    const px = new Float32Array(NS), pz = new Float32Array(NS), tx = new Float32Array(NS), tz = new Float32Array(NS);
    const nx = new Float32Array(NS), nz = new Float32Array(NS), raw = new Float32Array(NS), ph = new Float32Array(NS);
    let len = 0;
    for (let i = 0; i < NS; i++) { px[i] = pts[i].x; pz[i] = pts[i].z; }
    for (let i = 0; i < NS; i++) {
      const a = (i + NS - 1) % NS, b = (i + 1) % NS;
      const dx = px[b] - px[a], dz = pz[b] - pz[a], l = Math.hypot(dx, dz);
      tx[i] = dx / l; tz[i] = dz / l; nx[i] = -tz[i]; nz[i] = tx[i];
      len += Math.hypot(px[b] - px[i], pz[b] - pz[i]);
    }

    // road height = smoothed terrain under the road
    for (let i = 0; i < NS; i++) raw[i] = base(px[i], pz[i]);
    for (let i = 0; i < NS; i++) {
      let s = 0;
      for (let k = -6; k <= 6; k++) s += raw[(i + k + NS) % NS];
      ph[i] = s / 13;
    }

    const near = (x, z) => {
      let best = 1e18, bi = 0;
      for (let i = 0; i < NS; i++) {
        const dx = px[i] - x, dz = pz[i] - z, d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = i; }
      }
      return { d: Math.sqrt(best), i: bi };
    };

    // flattened road blends into the natural terrain over 5 to 14 m
    const height = (x, z) => {
      const n = near(x, z), t = Math.min(1, Math.max(0, (n.d - 5) / 9)), s = t * t * (3 - 2 * t);
      return ph[n.i] * (1 - s) + base(x, z) * s;
    };

    return { m, NS, px, pz, tx, tz, nx, nz, ph, len, segLen: len / NS, near, height };
  }

  // grayscale fbm canvas, used as a roughness map for the tyres
  function noiseCanvas(size = 256, seed = 1) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d'), img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const k = Math.floor(120 + fbm(x / 32 + seed, y / 32 + seed, 4, 0.5) * 135), o = (y * size + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = k; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  return { MAPS, create, noiseCanvas };
})();
