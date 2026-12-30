// Illustrated "photos" for the demo vault, drawn as SVG (rendered to JPEG by seed-demo.mjs).
// Original artwork, deterministic: every scene uses its own seeded random generator.

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const svg = (w, h, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;
const lin = (id, stops, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const rad = (id, stops) =>
  `<radialGradient id="${id}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
// The filter region is the whole canvas plus a margin, so wide blurred strokes are not cut off.
const blur = (id, sd) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-400" y="-400" width="3000" height="2400"><feGaussianBlur stdDeviation="${sd}"/></filter>`;
const f = (n) => n.toFixed(0);

// A jagged mountain ridge from x=0 to w, filled down to h.
function ridge(r, w, h, base, amp, steps) {
  let d = `M0 ${h} L0 ${f(base)}`;
  for (let i = 0; i <= steps; i++) d += ` L${f((i * w) / steps)} ${f(base - amp * (0.25 + 0.75 * r()))}`;
  return `${d} L${w} ${h} Z`;
}
// A smooth rolling hill line (for dunes, snow, lawns).
function hills(w, h, base, amp, waves, phase) {
  let d = `M0 ${h} L0 ${f(base + amp * Math.sin(phase))}`;
  for (let x = 0; x <= w; x += 20) d += ` L${x} ${f(base + amp * Math.sin((x / w) * Math.PI * waves + phase))}`;
  return `${d} L${w} ${h} Z`;
}
const pine = (x, y, s, c) => `<path d="M${f(x)} ${f(y - s * 3)} L${f(x - s)} ${f(y - s * 1.2)} L${f(x - s * 0.5)} ${f(y - s * 1.2)} L${f(x - s * 1.3)} ${f(y)} L${f(x + s * 1.3)} ${f(y)} L${f(x + s * 0.5)} ${f(y - s * 1.2)} L${f(x + s)} ${f(y - s * 1.2)} Z" fill="${c}"/>`;
const stars = (r, w, h, n) => Array.from({ length: n }, () =>
  `<circle cx="${f(r() * w)}" cy="${f(r() * h)}" r="${(0.6 + r() * 1.6).toFixed(1)}" fill="#fff" opacity="${(0.3 + r() * 0.7).toFixed(2)}"/>`).join('');

export const scenes = {
  'Sunset over the lake.jpg': () => {
    const r = rng(1), W = 1600, H = 1067;
    const glints = Array.from({ length: 14 }, (_, i) =>
      `<rect x="${f(800 - (90 - i * 5) * (0.6 + r() * 0.4))}" y="${700 + i * 22}" width="${f((180 - i * 10) * (0.6 + r() * 0.4))}" height="5" rx="2" fill="#ffd57e" opacity="${(0.7 - i * 0.04).toFixed(2)}"/>`).join('');
    return svg(W, H,
      lin('sky', [[0, '#2b1055'], [0.45, '#b4508f'], [0.8, '#ff8c42'], [1, '#ffc46b']]) + lin('lake', [[0, '#ff9d5c'], [0.3, '#8e3f7a'], [1, '#1d0b33']]) + rad('glow', [[0, '#ffe3a3', 0.9], [1, '#ff8c42', 0]]),
      `<rect width="${W}" height="680" fill="url(#sky)"/><circle cx="800" cy="430" r="280" fill="url(#glow)"/><circle cx="800" cy="430" r="80" fill="#ffd57e"/>
       <path d="${ridge(r, W, 700, 560, 220, 9)}" fill="#6a2c70"/><path d="${ridge(r, W, 700, 620, 160, 14)}" fill="#46205a"/><path d="${ridge(r, W, 700, 670, 90, 22)}" fill="#2d1440"/>
       <rect y="680" width="${W}" height="${H - 680}" fill="url(#lake)"/>${glints}`);
  },

  'Mountain hike.jpg': () => {
    const r = rng(2), W = 1600, H = 1067;
    const peak = (x, y, w, c) => `<path d="M${x - w} 760 L${x} ${y} L${x + w} 760 Z" fill="${c}"/><path d="M${x} ${y} L${f(x - w * 0.28)} ${f(y + (760 - y) * 0.28)} L${f(x - w * 0.1)} ${f(y + (760 - y) * 0.22)} L${f(x + w * 0.05)} ${f(y + (760 - y) * 0.3)} L${f(x + w * 0.28)} ${f(y + (760 - y) * 0.28)} Z" fill="#f8fafc"/>`;
    const cloud = (x, y, s) => [0, 1, 2, 3].map((i) => `<ellipse cx="${f(x + (i - 1.5) * 55 * s)}" cy="${f(y - (i % 3 ? 22 : 0) * s)}" rx="${f(70 * s)}" ry="${f(38 * s)}" fill="#fff" opacity="0.92"/>`).join('');
    const trees = Array.from({ length: 34 }, (_, i) => pine(i * 50 + r() * 30 - 20, 1067 - r() * 40, 30 + r() * 26, i % 2 ? '#1b4332' : '#2d6a4f')).join('');
    return svg(W, H, lin('sky', [[0, '#3a86ff'], [1, '#bde0fe']]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>${cloud(330, 210, 1.2)}${cloud(1180, 150, 0.9)}${cloud(900, 300, 0.6)}
       ${peak(520, 250, 420, '#64748b')}${peak(1050, 180, 480, '#475569')}${peak(1450, 330, 330, '#64748b')}
       <path d="${hills(W, H, 790, 30, 3, 0.5)}" fill="#6a994e"/><path d="${hills(W, H, 880, 40, 2, 2)}" fill="#40916c"/>${trees}`);
  },

  'Beach day.jpg': () => {
    const r = rng(3), W = 1600, H = 1067;
    const waves = Array.from({ length: 7 }, (_, i) => {
      const y = 620 + i * 32; let d = `M0 ${y}`;
      for (let x = 0; x <= W; x += 40) d += ` Q${x + 20} ${y - 8 - r() * 6} ${x + 40} ${y}`;
      return `<path d="${d}" stroke="#fff" stroke-width="3" fill="none" opacity="${(0.55 - i * 0.06).toFixed(2)}"/>`;
    }).join('');
    const leaf = (a) => { const x2 = 1230 + Math.cos(a) * 260, y2 = 330 + Math.sin(a) * 140 + 90;
      return `<path d="M1230 330 Q${f(1230 + Math.cos(a) * 150)} ${f(300 + Math.sin(a) * 60 - 40)} ${f(x2)} ${f(y2)}" stroke="#2d6a4f" stroke-width="34" stroke-linecap="round" fill="none"/>`; };
    return svg(W, H,
      lin('sky', [[0, '#48cae4'], [1, '#caf0f8']]) + lin('sea', [[0, '#00b4d8'], [1, '#0077b6']]) + lin('sand', [[0, '#f6e0a4'], [1, '#e9c46a']]) + rad('sun', [[0, '#fff7cc', 1], [0.35, '#ffe066', 0.9], [1, '#ffe066', 0]]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="330" cy="200" r="190" fill="url(#sun)"/>
       <rect y="590" width="${W}" height="300" fill="url(#sea)"/>${waves}
       <path d="M0 860 Q500 800 900 840 T1600 820 L1600 1067 L0 1067 Z" fill="url(#sand)"/>
       <path d="M1180 1000 Q1170 700 1230 330" stroke="#8d5524" stroke-width="30" fill="none"/>
       ${[-2.9, -2.3, -1.6, -0.9, -0.3, 0.4].map(leaf).join('')}
       <path d="M380 930 L380 690" stroke="#555" stroke-width="8"/><path d="M220 700 Q380 560 540 700 Z" fill="#e63946"/><path d="M300 700 Q380 560 460 700 Z" fill="#fff"/><path d="M350 700 Q380 560 410 700 Z" fill="#e63946"/>
       <rect x="300" y="905" width="200" height="22" rx="8" fill="#457b9d"/>`);
  },

  'City at night.jpg': () => {
    const r = rng(4), W = 1600, H = 1067;
    let x = 0, city = '';
    while (x < W) {
      const w = 70 + r() * 110, h = 220 + r() * 430, top = 840 - h;
      city += `<rect x="${f(x)}" y="${f(top)}" width="${f(w - 6)}" height="${f(h)}" fill="${r() > 0.5 ? '#111827' : '#1e293b'}"/>`;
      for (let wy = top + 18; wy < 820; wy += 26) for (let wx = x + 10; wx < x + w - 20; wx += 20) {
        if (r() < 0.42) city += `<rect x="${f(wx)}" y="${f(wy)}" width="9" height="13" fill="#fde68a" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`;
      }
      x += w;
    }
    return svg(W, H, lin('sky', [[0, '#050816'], [1, '#1e3a5f']]) + lin('water', [[0, '#16304f'], [1, '#050816']]) + rad('moon', [[0, '#f8fafc', 0.5], [1, '#f8fafc', 0]]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, 560, 160)}<circle cx="1280" cy="170" r="160" fill="url(#moon)"/><circle cx="1280" cy="170" r="58" fill="#f1f5f9"/>
       <g>${city}</g><rect y="840" width="${W}" height="${H - 840}" fill="url(#water)"/>
       <g transform="translate(0 1680) scale(1 -1)" opacity="0.28">${city}</g>`);
  },

  'Northern lights.jpg': () => {
    const r = rng(5), W = 1600, H = 1067;
    const band = (y, amp, c, sw) => { let d = `M-100 ${y}`; for (let x = -100; x <= W + 100; x += 100) d += ` Q${x + 50} ${f(y + (r() - 0.5) * amp)} ${x + 100} ${f(y + (r() - 0.5) * amp * 0.6)}`;
      return `<path d="${d}" stroke="${c}" stroke-width="${sw}" fill="none" filter="url(#b)" opacity="0.75"/>`; };
    const trees = Array.from({ length: 40 }, (_, i) => pine(i * 42 + r() * 20, 960 + r() * 20, 18 + r() * 22, '#020617')).join('');
    return svg(W, H, lin('sky', [[0, '#020617'], [1, '#0f2a3d']]) + blur('b', 38),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>${stars(r, W, 700, 220)}
       ${band(330, 260, '#34d399', 110)}${band(260, 220, '#2dd4bf', 60)}${band(420, 200, '#a78bfa', 70)}
       <path d="${hills(W, H, 860, 40, 2.5, 1)}" fill="#cbd5e1"/><path d="${hills(W, H, 930, 30, 3.5, 2.4)}" fill="#e2e8f0"/>${trees}`);
  },

  'Forest trail.jpg': () => {
    const r = rng(6), W = 1200, H = 1500;
    const layer = (y, n, s, c) => Array.from({ length: n }, (_, i) => pine((i + r()) * (W / n), y + r() * 30, s * (0.8 + r() * 0.4), c)).join('');
    const rays = [0, 1, 2, 3].map((i) => `<path d="M${380 + i * 140} 0 L${520 + i * 160} 0 L${300 + i * 260} 1500 L${120 + i * 250} 1500 Z" fill="#fff" opacity="0.06"/>`).join('');
    return svg(W, H, lin('sky', [[0, '#e9f5db'], [1, '#b5c99a']]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/>
       ${layer(700, 14, 55, '#97a97c')}${layer(850, 12, 75, '#718355')}${layer(1020, 10, 100, '#4f6d3a')}${layer(1230, 8, 130, '#31572c')}
       <path d="M520 1500 Q560 1250 640 1120 Q690 1050 650 980 L690 980 Q760 1060 720 1130 Q660 1260 760 1500 Z" fill="#c9a66b"/>
       ${layer(1560, 6, 170, '#1b4332')}${rays}`);
  },

  'Desert dunes.jpg': () => {
    const W = 1600, H = 1067;
    return svg(W, H, lin('sky', [[0, '#f4a261'], [0.6, '#f6d6a8'], [1, '#fdf0d5']]) + rad('sun', [[0, '#fffbeb', 1], [0.5, '#fde68a', 0.6], [1, '#fde68a', 0]]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="1150" cy="330" r="170" fill="url(#sun)"/>
       <path d="${hills(W, H, 640, 50, 1.6, 0.4)}" fill="#e9c46a"/><path d="${hills(W, H, 740, 70, 1.3, 2.2)}" fill="#e76f51" opacity="0.85"/>
       <path d="${hills(W, H, 830, 60, 1.1, 4)}" fill="#f4a261"/><path d="${hills(W, H, 940, 50, 1.8, 1)}" fill="#d4824e"/>
       <g fill="#264653"><rect x="300" y="770" width="16" height="90" rx="8"/><rect x="278" y="795" width="12" height="40" rx="6"/><rect x="326" y="785" width="12" height="35" rx="6"/></g>`);
  },

  'Lighthouse at dusk.jpg': () => {
    const r = rng(8), W = 1600, H = 1067;
    const stripes = [0, 1, 2].map((i) => `<path d="M${f(1033 - i * 9)} ${640 - i * 120} L${f(1167 + i * 9)} ${640 - i * 120} L${f(1160 + i * 8)} ${580 - i * 120} L${f(1040 - i * 8)} ${580 - i * 120} Z" fill="#e63946"/>`).join('');
    const sparkle = Array.from({ length: 40 }, () => `<rect x="${f(r() * W)}" y="${f(700 + r() * 300)}" width="${f(20 + r() * 60)}" height="3" fill="#f6bd60" opacity="${(0.15 + r() * 0.3).toFixed(2)}"/>`).join('');
    return svg(W, H, lin('sky', [[0, '#355070'], [0.55, '#b56576'], [1, '#eaac8b']]) + lin('sea', [[0, '#4a4e69'], [1, '#22223b']]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><path d="M1100 300 L-200 120 L-200 420 Z" fill="#fff7d6" opacity="0.22"/>
       <rect y="690" width="${W}" height="${H - 690}" fill="url(#sea)"/>${sparkle}
       <path d="M820 760 Q900 640 1020 650 L1250 640 Q1380 660 1450 760 Z" fill="#2b2d42"/>
       <path d="M1040 650 L1060 300 L1140 300 L1160 650 Z" fill="#f8f9fa"/>${stripes}
       <rect x="1050" y="250" width="100" height="55" rx="6" fill="#ffd166"/><path d="M1040 250 L1100 200 L1160 250 Z" fill="#2b2d42"/>`);
  },

  'Cherry blossoms.jpg': () => {
    const r = rng(9), W = 1080, H = 1350;
    const blossoms = Array.from({ length: 520 }, () => {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      return `<circle cx="${f(540 + Math.cos(a) * d * 470)}" cy="${f(470 + Math.sin(a) * d * 330)}" r="${f(14 + r() * 26)}" fill="${['#ffafcc', '#ffc8dd', '#f4acb7', '#ff8fab'][Math.floor(r() * 4)]}" opacity="${(0.55 + r() * 0.4).toFixed(2)}"/>`;
    }).join('');
    const petals = Array.from({ length: 30 }, () => { const cx = f(r() * W), cy = f(800 + r() * 500);
      return `<ellipse cx="${cx}" cy="${cy}" rx="9" ry="5" fill="#ffafcc" transform="rotate(${f(r() * 180)} ${cx} ${cy})" opacity="0.8"/>`; }).join('');
    return svg(W, H, lin('sky', [[0, '#bde0fe'], [1, '#fff1f2']]),
      `<rect width="${W}" height="${H}" fill="url(#sky)"/><path d="${hills(W, H, 1130, 25, 1.5, 0.3)}" fill="#a7c957"/>
       <path d="M520 1180 Q500 950 540 700 Q560 600 470 480 M540 760 Q640 640 760 560 M530 880 Q420 780 300 720" stroke="#6b4226" stroke-width="44" stroke-linecap="round" fill="none"/>
       ${blossoms}${petals}`);
  },
};
