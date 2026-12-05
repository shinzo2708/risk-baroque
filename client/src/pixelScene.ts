// Escenas animadas en pixel art, al estilo de las ilustraciones de los sucesos
// de Crusader Kings: festín, duelo, estudio, boda, oración, ofrenda,
// sacrificio, las etapas de los viajes (bandidos, tormenta, posada, fiebres,
// ermitaño, caballero, buhonero, ruinas, río, aldea, señal, santuario, corte,
// cacería, torneo, taberna, cripta) y los actos de los dioses (milagro,
// plaga, terremoto, sequía, tormenta, bendición, maldición, señal, sueño,
// campeón, cisma y la aparición de un dios).
export const SW = 192;
export const SH = 108;

export interface SceneOpts {
  /** Color del reino del rey y de otro reino (banderas, ropas). */
  colorA?: string;
  colorB?: string;
  /** Dios que aparece: color de su dominio, icono y si es diosa. */
  god?: { color: string; icon: string; female: boolean; name?: string };
}

type C = CanvasRenderingContext2D;
const INK = '#2a1f16';
const SKIN = '#e8c39e';

function rnd(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function px(c: C, x: number, y: number, w: number, h: number, col: string) {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

function sky(c: C, top: string, bottom: string, until = SH) {
  // Bandas con trama: degradado en pixel art.
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const y0 = Math.floor((until * i) / steps), y1 = Math.floor((until * (i + 1)) / steps);
    px(c, 0, y0, SW, y1 - y0, i < steps / 2 ? top : bottom);
    if (i === steps / 2 - 1) for (let x = (i % 2); x < SW; x += 2) px(c, x, y1 - 1, 1, 1, bottom);
  }
}
function stars(c: C, t: number, n = 30) {
  const r = rnd(7);
  for (let i = 0; i < n; i++) {
    const x = r() * SW, y = r() * SH * 0.55;
    if (Math.sin(t * 3 + i) > -0.3) px(c, x, y, 1, 1, i % 4 ? '#f3e6c4' : '#fff6c8');
  }
}
function ground(c: C, y: number, a: string, b: string) {
  px(c, 0, y, SW, SH - y, a);
  for (let yy = y + 2; yy < SH; yy += 3) for (let x = (yy % 6); x < SW; x += 6) px(c, x, yy, 2, 1, b);
}
function hills(c: C, y: number, col: string, seed = 1) {
  for (let x = 0; x < SW; x++) {
    const h = Math.round(Math.sin(x / 17 + seed) * 5 + Math.sin(x / 7 + seed * 2) * 2 + 8);
    px(c, x, y - h, 1, h, col);
  }
}
function sun(c: C, x: number, y: number, r: number, col: string, t = 0) {
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.round(Math.sqrt(r * r - dy * dy));
    px(c, x - w, y + dy, w * 2, 1, col);
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + t * 0.3;
    px(c, x + Math.cos(a) * (r + 3), y + Math.sin(a) * (r + 3), 1, 1, col);
  }
}
function cloud(c: C, x: number, y: number, col = '#efe4c8') {
  px(c, x + 4, y, 14, 4, col);
  px(c, x, y + 3, 24, 5, col);
  px(c, x + 6, y - 3, 8, 4, col);
}
function clouds(c: C, t: number, y: number, col?: string) {
  for (let k = 0; k < 4; k++) cloud(c, ((k * 60 + t * 6) % (SW + 40)) - 30, y + (k % 2) * 6, col);
}
function rain(c: C, t: number, n = 70, col = '#9db4c8') {
  const r = rnd(3);
  for (let i = 0; i < n; i++) {
    const x = (r() * SW + t * 40) % SW, y = (r() * SH + t * 120 * (0.8 + r() * 0.4)) % SH;
    px(c, x, y, 1, 4, col);
  }
}
function snowfall(c: C, t: number, n = 50) {
  const r = rnd(5);
  for (let i = 0; i < n; i++) {
    const x = (r() * SW + Math.sin(t + i) * 6) % SW, y = (r() * SH + t * 18 * (0.6 + r() * 0.6)) % SH;
    px(c, x, y, 1, 1, '#ffffff');
  }
}
function fire(c: C, x: number, y: number, s: number, t: number) {
  for (let k = 0; k < 6 * s; k++) {
    const fx = x + Math.sin(t * 9 + k * 1.7) * 2 * s + (k % 3) - 1;
    const fy = y - ((t * 20 + k * 5) % (8 * s));
    px(c, fx, fy, 2, 2, k % 3 === 0 ? '#ffd27a' : k % 3 === 1 ? '#e8642a' : '#c8102e');
  }
  px(c, x - 3 * s, y, 6 * s + 1, 2, '#5a3e26');
}
function candle(c: C, x: number, y: number, t: number) {
  px(c, x, y, 2, 5, '#efe4c8');
  px(c, x, y - 2 - (Math.sin(t * 12 + x) > 0 ? 1 : 0), 2, 2, '#ffd27a');
}
function smoke(c: C, x: number, y: number, t: number, n = 8, col = '#8a8078') {
  for (let k = 0; k < n; k++) {
    const p = (t * 0.5 + k / n) % 1;
    px(c, x + Math.sin(p * 6 + k) * 4, y - p * 30, 3 - p * 2 + 1, 2, col);
  }
}
function sparkles(c: C, t: number, x: number, y: number, w: number, h: number, col = '#ffe07a', n = 14) {
  const r = rnd(11);
  for (let i = 0; i < n; i++) {
    const sx = x + r() * w, sy = y + r() * h;
    if (Math.sin(t * 5 + i * 1.3) > 0.3) {
      px(c, sx, sy, 1, 1, col);
      if (Math.sin(t * 5 + i) > 0.8) {
        px(c, sx - 1, sy, 3, 1, col);
        px(c, sx, sy - 1, 1, 3, col);
      }
    }
  }
}

interface PersonOpt {
  body?: string;
  head?: string;
  hat?: 'crown' | 'hood' | 'helmet' | 'veil' | 'none';
  arm?: 'down' | 'up' | 'sword' | 'staff' | 'cup' | 'lance';
  dress?: boolean;
  flip?: boolean;
  bob?: number;
}
/** Figura de 10×16 px con ropa, sombrero y algo en la mano. */
function person(c: C, x: number, y: number, t: number, o: PersonOpt = {}) {
  const body = o.body ?? '#7a3a24';
  const bob = Math.round(Math.sin(t * 4 + x) * (o.bob ?? 0.6));
  const yy = y + bob;
  px(c, x + 3, yy, 4, 4, INK);
  px(c, x + 4, yy + 1, 2, 3, o.head ?? SKIN);
  if (o.hat === 'crown') {
    px(c, x + 3, yy - 2, 4, 2, '#c9921e');
    px(c, x + 3, yy - 3, 1, 1, '#c9921e');
    px(c, x + 6, yy - 3, 1, 1, '#c9921e');
  } else if (o.hat === 'hood') px(c, x + 3, yy - 1, 4, 3, body);
  else if (o.hat === 'helmet') px(c, x + 3, yy - 1, 4, 3, '#9aa3ab');
  else if (o.hat === 'veil') px(c, x + 2, yy - 1, 6, 5, '#efe8d6');
  px(c, x + 1, yy + 4, 8, 7, INK);
  px(c, x + 2, yy + 5, 6, 6, body);
  if (o.dress) {
    px(c, x, yy + 10, 10, 5, INK);
    px(c, x + 1, yy + 10, 8, 4, body);
  } else {
    px(c, x + 2, yy + 11, 2, 4, INK);
    px(c, x + 6, yy + 11, 2, 4, INK);
  }
  const hx = o.flip ? x : x + 8;
  switch (o.arm ?? 'down') {
    case 'up':
      px(c, hx, yy + 1, 2, 5, body);
      break;
    case 'sword':
      px(c, hx, yy + 5, 2, 2, body);
      px(c, o.flip ? hx - 5 : hx + 2, yy + 5, 5, 1, '#d8dee2');
      break;
    case 'staff':
      px(c, hx, yy - 3, 1, 18, '#7a5634');
      break;
    case 'cup':
      px(c, hx, yy + 3, 2, 3, '#c9921e');
      break;
    case 'lance':
      px(c, o.flip ? hx - 12 : hx, yy + 4, 14, 1, '#a07a4a');
      break;
  }
}
function horse(c: C, x: number, y: number, t: number, col = '#6e4a2e', flip = false, rider?: PersonOpt) {
  const leg = Math.sin(t * 10 + x) > 0 ? 1 : 0;
  px(c, x, y + 4, 18, 7, col);
  px(c, flip ? x - 4 : x + 16, y, 5, 7, col);
  px(c, flip ? x - 5 : x + 19, y + 1, 2, 2, INK);
  for (const lx of [2, 6, 11, 15]) px(c, x + lx, y + 11, 2, 4 + ((lx % 2 ? leg : 1 - leg) ? 0 : -1), INK);
  px(c, flip ? x + 17 : x - 2, y + 5, 2, 6, INK);
  if (rider) person(c, x + 4, y - 10, t, { ...rider, bob: 0.3 });
}
function banner(c: C, x: number, y: number, col: string, t: number, h = 22) {
  px(c, x, y, 1, h, INK);
  for (let k = 0; k < 10; k++) {
    const dy = Math.round(Math.sin(t * 5 + k * 0.6) * 1);
    px(c, x + 1 + k, y + 1 + dy, 1, 7, col);
  }
  px(c, x - 1, y - 1, 3, 2, '#c9921e');
}
function tree(c: C, x: number, y: number, s = 1, col = '#4f6b35', t = 0) {
  const sw = Math.round(Math.sin(t * 2 + x) * 0.6);
  px(c, x + 4 * s, y + 8 * s, 2 * s, 6 * s, '#5a3e26');
  px(c, x + sw, y, 10 * s, 9 * s, col);
  px(c, x + 2 * s + sw, y - 3 * s, 6 * s, 4 * s, col);
  px(c, x + 2 * s + sw, y + 1, 3 * s, 2 * s, '#6f8a4a');
}
function pine(c: C, x: number, y: number, s = 1) {
  for (let r = 0; r < 12 * s; r++) px(c, x - Math.floor(r / 2), y + r, Math.floor(r / 2) * 2 + 1, 1, r % 4 === 3 ? '#2b4428' : '#3f5f36');
  px(c, x, y + 12 * s, 1, 3 * s, '#5a3e26');
}
function castleBg(c: C, x: number, y: number, col = '#5a5048', flag?: string, t = 0) {
  px(c, x, y, 40, 30, col);
  px(c, x - 6, y - 10, 10, 40, col);
  px(c, x + 36, y - 10, 10, 40, col);
  for (let k = 0; k < 40; k += 5) px(c, x + k, y - 3, 3, 3, col);
  px(c, x + 16, y + 16, 8, 14, INK);
  if (flag) banner(c, x + 40, y - 30, flag, t, 20);
}
function wall(c: C, col = '#5a4a3a', stone = '#4a3c30') {
  px(c, 0, 0, SW, SH, col);
  for (let y = 0; y < SH; y += 8) for (let x = (y / 8) % 2 ? 0 : 8; x < SW; x += 16) px(c, x, y, 15, 7, stone);
}
function waves(c: C, y: number, t: number, col = '#4f7fa8') {
  px(c, 0, y, SW, SH - y, col);
  for (let yy = y + 2; yy < SH; yy += 4) for (let x = 0; x < SW; x += 10) px(c, (x + t * 10 * (yy % 8 ? 1 : -1)) % SW, yy + Math.round(Math.sin(t * 2 + x) * 1), 5, 1, '#9dbcc4');
}

// --- escenas ---

type Scene = (c: C, t: number, o: SceneOpts) => void;
const A = (o: SceneOpts) => o.colorA ?? '#8a1f2b';
const B = (o: SceneOpts) => o.colorB ?? '#3f6fa0';

const SCENES: Record<string, Scene> = {
  festin: (c, t, o) => {
    wall(c, '#4a3020', '#3d281a');
    for (let k = 0; k < 4; k++) banner(c, 20 + k * 48, 6, k % 2 ? A(o) : B(o), t, 18);
    for (let k = 0; k < 6; k++) candle(c, 20 + k * 30, 46, t);
    px(c, 10, 60, 172, 8, '#7a5634');
    px(c, 10, 60, 172, 2, '#efe4c8');
    for (let k = 0; k < 8; k++) px(c, 18 + k * 21, 56, 6, 4, k % 3 ? '#c9921e' : '#a0412d');
    person(c, 86, 40, t, { body: A(o), hat: 'crown', arm: 'cup' });
    for (let k = 0; k < 6; k++) person(c, 20 + k * 26 + (k > 2 ? 26 : 0), 44, t * (1 + k * 0.1), { body: ['#3f6fa0', '#5d7a3e', '#8a6440', '#6d4c7a', '#7a3a24', '#c87a8a'][k], arm: k % 2 ? 'cup' : 'up', dress: k % 3 === 2, bob: 1.2 });
    // Juglar dando volteretas.
    const jx = 90 + Math.sin(t * 2) * 50;
    person(c, jx, 78 - Math.abs(Math.sin(t * 4)) * 8, t, { body: '#c9921e', hat: 'hood', bob: 0 });
    ground(c, 96, '#3d281a', '#2a1c11');
  },
  duelo: (c, t) => {
    sky(c, '#9db4c8', '#c9d6dc', 70);
    castleBg(c, 76, 34, '#8a8078');
    ground(c, 70, '#a8906a', '#8a7454');
    const lunge = Math.sin(t * 3);
    person(c, 70 + lunge * 8, 52, t, { body: '#8a1f2b', hat: 'crown', arm: 'sword', bob: 0 });
    person(c, 110 - lunge * 8, 52, t, { body: '#3a3a3a', hat: 'helmet', arm: 'sword', flip: true, bob: 0 });
    if (Math.abs(lunge) > 0.9) sparkles(c, t, 88, 54, 14, 6, '#fff6c8', 8);
    for (let k = 0; k < 9; k++) person(c, 6 + k * 20, 80, t + k, { body: ['#5d7a3e', '#6d4c7a', '#8a6440'][k % 3], arm: k % 2 ? 'up' : 'down', bob: 1 });
  },
  study: (c, t) => {
    wall(c, '#5a4632', '#4a3a28');
    px(c, 130, 10, 40, 30, '#2f4f6a');
    px(c, 149, 10, 2, 30, INK);
    px(c, 130, 24, 40, 2, INK);
    for (let k = 0; k < 6; k++) px(c, 16 + k * 7, 20, 5, 22, ['#8a1f2b', '#3f6fa0', '#5d7a3e', '#c9921e', '#6d4c7a', '#7a5634'][k]);
    px(c, 12, 42, 50, 3, '#7a5634');
    px(c, 50, 66, 70, 6, '#7a5634');
    const page = Math.floor(t * 1.5) % 2;
    px(c, 72, 60, 12, 6, '#efe4c8');
    px(c, 84, 60 - page, 12, 6, '#f7efd9');
    candle(c, 104, 58, t);
    person(c, 52, 50, t, { body: '#5a3e26', hat: 'hood', arm: 'staff' });
    person(c, 90, 52, t, { body: '#3f6fa0', arm: page ? 'up' : 'down' });
    ground(c, 86, '#4a3a28', '#3d2f20');
  },
  wedding: (c, t, o) => {
    sky(c, '#c9e0e8', '#efe4c8', 70);
    px(c, 70, 18, 52, 52, '#d8c9a0');
    px(c, 88, 2, 16, 30, '#d8c9a0');
    px(c, 95, -4, 2, 8, INK);
    px(c, 92, -2, 8, 2, INK);
    px(c, 88, 48, 16, 22, '#5a3e26');
    ground(c, 70, '#86a04c', '#6f8a3e');
    person(c, 80, 58, t, { body: A(o), hat: 'crown' });
    person(c, 102, 58, t, { body: '#efe8d6', hat: 'veil', dress: true });
    for (let k = 0; k < 7; k++) person(c, 8 + k * 9 + (k > 3 ? 120 : 0), 64, t + k, { body: ['#3f6fa0', '#c87a8a', '#5d7a3e', '#8a6440'][k % 4], arm: 'up', dress: k % 2 === 1, bob: 1.4 });
    const r = rnd(2);
    for (let i = 0; i < 30; i++) px(c, (r() * SW + t * 8) % SW, (r() * 60 + t * 20 + i * 3) % 90, 1, 1, i % 2 ? '#c8574a' : '#e8d870');
    // Campana que se balancea.
    px(c, 93 + Math.round(Math.sin(t * 4) * 2), 16, 6, 5, '#c9921e');
  },
  prayer: (c, t, o) => {
    wall(c, '#3d3046', '#332840');
    for (let k = 0; k < 5; k++) {
      const a = 0.25 + 0.1 * Math.sin(t * 2 + k);
      c.fillStyle = `rgba(255,236,170,${a})`;
      c.beginPath();
      c.moveTo(80 + k * 8, 0);
      c.lineTo(60 + k * 16, 90);
      c.lineTo(68 + k * 16, 90);
      c.lineTo(84 + k * 8, 0);
      c.fill();
    }
    px(c, 70, 60, 52, 14, '#d8c9a0');
    px(c, 70, 60, 52, 2, '#efe4c8');
    for (let k = 0; k < 7; k++) candle(c, 72 + k * 7, 55, t);
    px(c, 92, 30, 8, 26, o.god?.color ?? '#c9921e');
    px(c, 88, 26, 16, 6, o.god?.color ?? '#c9921e');
    person(c, 90, 78, t, { body: A(o), hat: 'crown', arm: 'up', bob: 0.2 });
    ground(c, 96, '#2a2030', '#1f1826');
    sparkles(c, t, 80, 20, 40, 40, '#fff6c8', 8);
  },
  offering: (c, t, o) => {
    SCENES.prayer(c, t, o);
    for (let k = 0; k < 6; k++) {
      const p = (t * 0.6 + k / 6) % 1;
      px(c, 60 + k * 14, 70 - p * 14, 4, 3, '#c9921e');
    }
    px(c, 40, 80, 20, 10, '#7a5634');
    px(c, 41, 78, 18, 4, '#c9921e');
  },
  sacrifice: (c, t, o) => {
    sky(c, '#5a2a1e', '#a8322a', 70);
    ground(c, 70, '#5a3e26', '#4a3220');
    px(c, 74, 52, 44, 20, '#8a8078');
    px(c, 74, 52, 44, 3, '#b9b2a2');
    fire(c, 96, 52, 3, t);
    smoke(c, 96, 30, t, 14, '#5a4a40');
    for (let k = 0; k < 5; k++) person(c, 14 + k * 12, 58, t + k, { body: '#efe8d6', hat: 'hood', arm: 'up', bob: 0.5 });
    person(c, 130, 56, t, { body: A(o), hat: 'crown' });
    for (let k = 0; k < 3; k++) {
      const x = 150 + k * 12;
      px(c, x, 64, 10, 6, '#efe8d6');
      px(c, x + 8, 62, 4, 4, '#efe8d6');
    }
  },
  bandits: (c, t, o) => {
    sky(c, '#7a8a6a', '#9aa880', 60);
    for (let k = 0; k < 9; k++) tree(c, k * 22 - 4, 22 + (k % 2) * 6, 1, '#3f5a2e', t);
    ground(c, 66, '#6e5032', '#5a4028');
    horse(c, 30, 56, t * 0.2, '#6e4a2e', false, { body: A(o), hat: 'crown' });
    for (let k = 0; k < 4; k++) person(c, 110 + k * 16, 56 + (k % 2) * 4, t + k, { body: '#4a4038', hat: 'hood', arm: k % 2 ? 'sword' : 'staff', flip: true, bob: 1.5 });
    if (Math.sin(t * 2) > 0.7) sparkles(c, t, 90, 56, 16, 10, '#fff6c8', 6);
  },
  storm: (c, t) => {
    const flash = Math.sin(t * 1.7) > 0.97 || Math.sin(t * 2.3 + 1) > 0.985;
    sky(c, flash ? '#c9d6e0' : '#2a3440', flash ? '#e8eef2' : '#3d4a56', 70);
    if (flash) {
      let x = 120;
      for (let y = 0; y < 60; y += 4) {
        x += (y % 8 ? 3 : -3);
        px(c, x, y, 2, 5, '#fff6c8');
      }
    }
    clouds(c, t, 6, '#4a5866');
    hills(c, 74, '#2f3a2a', 3);
    ground(c, 74, '#3d3428', '#2f281e');
    rain(c, t, 110);
    horse(c, 60 + Math.sin(t) * 4, 62, t * 0.6, '#5a3e26', false, { body: '#5a4a6a', hat: 'hood' });
    px(c, 100, 70, 20, 8, '#5a3e26');
  },
  inn: (c, t, o) => {
    wall(c, '#5a3e26', '#4a3220');
    fire(c, 30, 70, 3, t);
    px(c, 14, 40, 32, 34, '#3d2f20');
    px(c, 18, 70, 24, 4, '#2a1c11');
    px(c, 70, 66, 50, 5, '#7a5634');
    px(c, 136, 66, 40, 5, '#7a5634');
    for (let k = 0; k < 3; k++) person(c, 74 + k * 16, 52, t + k, { body: ['#3f6fa0', '#8a6440', '#6d4c7a'][k], arm: 'cup', bob: 1 });
    person(c, 140, 52, t, { body: A(o), hat: 'hood' });
    person(c, 160, 52, t + 3, { body: '#5d7a3e', arm: Math.sin(t * 6) > 0 ? 'up' : 'down' });
    // Dados rodando.
    px(c, 154 + Math.round(Math.sin(t * 8) * 3), 63, 2, 2, '#efe4c8');
    ground(c, 86, '#3d2f20', '#2f2418');
  },
  sickness: (c, t, o) => {
    wall(c, '#4a4038', '#3d342e');
    px(c, 50, 62, 90, 14, '#efe8d6');
    px(c, 46, 56, 8, 24, '#7a5634');
    px(c, 136, 56, 8, 24, '#7a5634');
    person(c, 56, 56, t, { body: A(o), hat: 'crown', bob: 0.2 });
    px(c, 60, 50 - Math.abs(Math.sin(t * 3)) * 2, 1, 2, '#9dbcc4');
    person(c, 150, 50, t, { body: '#2a1f16', hat: 'hood', arm: 'staff' });
    candle(c, 150, 80, t);
    candle(c, 40, 80, t);
    ground(c, 92, '#3d342e', '#2f2824');
  },
  hermit: (c, t) => {
    sky(c, '#b8c8b0', '#d8dcc0', 60);
    hills(c, 60, '#7a7060', 2);
    px(c, 110, 30, 60, 40, '#6a6058');
    px(c, 124, 46, 20, 24, '#2a1f16');
    fire(c, 134, 70, 1, t);
    ground(c, 70, '#8a7a5a', '#766848');
    person(c, 130, 52, t, { body: '#8a7a5a', hat: 'hood', arm: 'staff' });
    person(c, 70, 54, t, { body: '#8a1f2b', hat: 'crown' });
    sparkles(c, t, 120, 30, 30, 20, '#fff6c8', 5);
  },
  knight: (c, t, o) => {
    sky(c, '#9db4c8', '#c9d6dc', 64);
    px(c, 60, 64, 80, 6, '#7a5634');
    for (let k = 0; k < 8; k++) px(c, 62 + k * 10, 70, 2, 10, '#5a3e26');
    waves(c, 80, t);
    ground(c, 64, '#86a04c', '#6f8a3e');
    px(c, 60, 64, 80, 6, '#7a5634');
    horse(c, 100, 48, t * 0.3, '#2a2a2a', true, { body: '#9aa3ab', hat: 'helmet', arm: 'lance', flip: true });
    banner(c, 132, 30, '#3a3a3a', t);
    horse(c, 20, 48, t * 0.3, '#6e4a2e', false, { body: A(o), hat: 'crown' });
  },
  merchant: (c, t) => {
    sky(c, '#e8d8a8', '#f0e4c0', 60);
    ground(c, 66, '#a8906a', '#8a7454');
    px(c, 70, 44, 50, 20, '#8a6440');
    px(c, 72, 38, 46, 8, '#efe8d6');
    for (let k = 0; k < 6; k++) px(c, 76 + k * 7, 48 + (k % 2) * 3, 4, 4, ['#c9921e', '#3f9a5a', '#c8102e', '#3f6fa0', '#efe4c8', '#6d4c7a'][k]);
    px(c, 74, 64, 6, 6, INK);
    px(c, 108, 64, 6, 6, INK);
    person(c, 124, 50, t, { body: '#6d4c7a', hat: 'hood', arm: Math.sin(t * 3) > 0 ? 'up' : 'down' });
    person(c, 40, 50, t, { body: '#8a1f2b', hat: 'crown' });
    sparkles(c, t, 76, 44, 40, 14, '#ffe07a', 6);
  },
  ruins: (c, t) => {
    sky(c, '#a8b4a0', '#c8ccb0', 64);
    ground(c, 70, '#7a7a5a', '#686848');
    for (const [x, h] of [[30, 30], [52, 18], [120, 36], [150, 22]] as const) {
      px(c, x, 70 - h, 10, h, '#9a9488');
      px(c, x, 70 - h, 10, 2, '#b9b2a2');
    }
    px(c, 30, 40, 36, 4, '#9a9488');
    for (let k = 0; k < 6; k++) tree(c, k * 34, 52, 1, '#5d7a3e', t);
    person(c, 86, 54, t, { body: '#8a1f2b', hat: 'crown', arm: 'staff' });
    sparkles(c, t, 120, 40, 20, 20, '#ffe07a', 4);
  },
  river: (c, t) => {
    sky(c, '#9db4c8', '#c9d6dc', 50);
    hills(c, 50, '#6f8a4a', 4);
    ground(c, 50, '#86a04c', '#6f8a3e');
    waves(c, 66, t * 2, '#3c5f7e');
    px(c, 0, 62, SW, 4, '#7a6a4a');
    horse(c, 70 + Math.sin(t * 0.5) * 10, 58, t * 0.5, '#6e4a2e', false, { body: '#8a1f2b', hat: 'crown' });
    px(c, 130, 70, 24, 6, '#7a5634');
    person(c, 138, 58, t, { body: '#5a4a3a', arm: 'staff' });
  },
  village: (c, t, o) => {
    sky(c, '#c9e0e8', '#e8eef0', 56);
    ground(c, 70, '#a8906a', '#8a7454');
    for (let k = 0; k < 4; k++) {
      const x = 10 + k * 46;
      px(c, x, 44, 30, 26, '#efe4c8');
      px(c, x - 2, 36, 34, 10, '#a0412d');
      px(c, x + 12, 56, 6, 14, '#5a3e26');
      smoke(c, x + 24, 34, t + k, 5);
    }
    person(c, 90, 60, t, { body: A(o), hat: 'crown' });
    for (let k = 0; k < 6; k++) person(c, 20 + k * 28, 76, t + k * 2, { body: ['#8a6440', '#5d7a3e', '#7a5634', '#c87a8a'][k % 4], arm: 'up', dress: k % 2 === 1, bob: 1.3 });
  },
  omen: (c, t) => {
    sky(c, '#3a4a5a', '#7a8aa0', 64);
    stars(c, t, 20);
    for (let k = 0; k < 8; k++) pine(c, k * 26 + 8, 30 + (k % 2) * 6, 2);
    ground(c, 66, '#3d4a2e', '#2f3a22');
    // Ciervo blanco con halo.
    const dx = 100;
    px(c, dx, 52, 16, 7, '#f4f1ea');
    px(c, dx + 13, 46, 4, 7, '#f4f1ea');
    px(c, dx + 12, 42, 1, 4, '#d8c9a0');
    px(c, dx + 16, 42, 1, 4, '#d8c9a0');
    for (const lx of [1, 4, 11, 14]) px(c, dx + lx, 59, 1, 6, '#f4f1ea');
    sparkles(c, t, dx - 8, 36, 32, 28, '#fff6c8', 16);
    person(c, 40, 52, t, { body: '#8a1f2b', hat: 'crown', arm: 'up' });
  },
  temple: (c, t, o) => {
    sky(c, '#e8d8a8', '#f4ecd0', 60);
    px(c, 50, 20, 92, 50, '#efe4c8');
    for (let k = 0; k < 6; k++) px(c, 56 + k * 16, 30, 6, 40, '#d8c9a0');
    px(c, 46, 14, 100, 8, '#b9ab92');
    px(c, 86, 0, 20, 16, '#b9ab92');
    px(c, 90, 50, 12, 20, '#2a1f16');
    sparkles(c, t, 86, 44, 20, 26, '#ffe07a', 10);
    ground(c, 70, '#d8c9a0', '#c0b088');
    for (let k = 0; k < 10; k++) person(c, 6 + k * 18, 74 + (k % 2) * 3, t + k, { body: '#efe8d6', hat: 'hood', arm: k % 3 ? 'staff' : 'up', bob: 0.5 });
    person(c, 92, 54, t, { body: A(o), hat: 'crown', arm: 'up' });
  },
  court: (c, t, o) => {
    wall(c, '#4a3048', '#3d2840');
    for (let k = 0; k < 5; k++) banner(c, 16 + k * 40, 6, B(o), t, 22);
    px(c, 80, 30, 32, 40, '#c9921e');
    px(c, 84, 34, 24, 34, B(o));
    person(c, 91, 44, t, { body: B(o), hat: 'crown' });
    px(c, 0, 76, SW, 32, '#8a1f2b');
    for (let k = 0; k < 4; k++) person(c, 20 + k * 14 + (k > 1 ? 110 : 0), 62, t + k, { body: '#6d4c7a', arm: 'down', dress: k % 2 === 0 });
    person(c, 70, 64, t, { body: A(o), hat: 'crown', arm: 'up' });
    // Músico con laúd.
    person(c, 150, 62, t, { body: '#c9921e', arm: Math.sin(t * 8) > 0 ? 'up' : 'cup' });
  },
  hunt: (c, t, o) => {
    sky(c, '#c9d6b0', '#dce4c0', 56);
    for (let k = 0; k < 10; k++) tree(c, k * 20 - 6, 28 + (k % 3) * 4, 1, '#4f6b35', t);
    ground(c, 66, '#6f8a3e', '#5d7a32');
    const dx = 150 - ((t * 30) % 220);
    px(c, dx, 54, 14, 6, '#8a5a3a');
    px(c, dx - 3, 49, 4, 6, '#8a5a3a');
    px(c, dx - 4, 45, 1, 4, '#d8c9a0');
    px(c, dx, 45, 1, 4, '#d8c9a0');
    for (const lx of [1, 4, 9, 12]) px(c, dx + lx, 60, 1, 5 + (Math.sin(t * 12 + lx) > 0 ? 0 : -1), '#5a3e26');
    horse(c, dx + 50, 50, t, '#6e4a2e', true, { body: A(o), hat: 'crown', arm: 'lance', flip: true });
    for (let k = 0; k < 3; k++) {
      const hx = dx + 30 + k * 8;
      px(c, hx, 60, 6, 3, '#d8c9a0');
      px(c, hx - 2, 58, 3, 3, '#d8c9a0');
    }
  },
  tournament: (c, t, o) => {
    sky(c, '#9db4c8', '#c9d6dc', 50);
    for (let k = 0; k < 5; k++) {
      const x = 6 + k * 40;
      px(c, x, 26, 26, 20, k % 2 ? A(o) : B(o));
      for (let s = 0; s < 26; s += 4) px(c, x + s, 26, 2, 20, '#efe4c8');
      banner(c, x + 12, 8, k % 2 ? B(o) : A(o), t, 18);
    }
    ground(c, 50, '#86a04c', '#6f8a3e');
    px(c, 0, 72, SW, 3, '#7a5634');
    const p = (Math.sin(t * 1.2) + 1) / 2;
    horse(c, 10 + p * 70, 56, t, '#6e4a2e', false, { body: A(o), hat: 'helmet', arm: 'lance' });
    horse(c, 166 - p * 70, 58, t, '#2a2a2a', true, { body: B(o), hat: 'helmet', arm: 'lance', flip: true });
    if (p > 0.95) sparkles(c, t, 90, 56, 12, 10, '#fff6c8', 10);
    for (let k = 0; k < 14; k++) person(c, 2 + k * 14, 88, t + k, { body: ['#3f6fa0', '#c87a8a', '#5d7a3e', '#8a6440'][k % 4], arm: 'up', bob: 1.6 });
  },
  tavern: (c, t, o) => SCENES.inn(c, t, o),
  crypt: (c, t, o) => {
    wall(c, '#2a2420', '#221c18');
    px(c, 70, 50, 52, 22, '#5a5048');
    px(c, 70, 50, 52, 3, '#8a8078');
    sparkles(c, t, 84, 34, 24, 18, '#ffe07a', 14);
    px(c, 92, 44, 8, 8, '#c9921e');
    for (let k = 0; k < 4; k++) {
      px(c, 20 + k * 44, 14, 2, 20, '#5a3e26');
      fire(c, 21 + k * 44, 14, 1, t + k);
    }
    person(c, 40, 56, t, { body: A(o), hat: 'crown', arm: 'staff' });
    ground(c, 80, '#221c18', '#1a1512');
    // Calaveras.
    for (let k = 0; k < 5; k++) px(c, 130 + k * 9, 76, 5, 4, '#d8d0c0');
  },
  // --- actos de los dioses ---
  miracle: (c, t, o) => {
    sky(c, '#f4e4b0', '#fff6d8', 64);
    for (let k = 0; k < 7; k++) {
      c.fillStyle = `rgba(255,230,140,${0.25 + 0.1 * Math.sin(t * 2 + k)})`;
      c.beginPath();
      c.moveTo(96, -10);
      c.lineTo(k * 32 - 10, 80);
      c.lineTo(k * 32 + 6, 80);
      c.fill();
    }
    ground(c, 64, '#e3c766', '#c9b052');
    for (let x = 0; x < SW; x += 4) px(c, x, 58 + Math.round(Math.sin(t * 3 + x / 8)), 1, 8, '#c9a23a');
    for (let k = 0; k < 6; k++) person(c, 10 + k * 32, 70, t + k, { body: ['#8a6440', '#5d7a3e', '#7a5634'][k % 3], arm: 'up', bob: 1.5 });
    sparkles(c, t, 0, 0, SW, 60, o.god?.color ?? '#ffe07a', 24);
  },
  plague: (c, t) => {
    sky(c, '#5a6a4a', '#7a8a5a', 60);
    for (let k = 0; k < 4; k++) {
      const x = 12 + k * 46;
      px(c, x, 44, 30, 26, '#c8c0a8');
      px(c, x - 2, 36, 34, 10, '#6a5a4a');
      px(c, x + 12, 52, 6, 6, '#8a1f2b');
      px(c, x + 14, 50, 2, 10, '#8a1f2b');
    }
    ground(c, 70, '#6a6048', '#5a5038');
    person(c, 90, 56, t, { body: '#1a1a1a', hat: 'hood', arm: 'staff' });
    px(c, 98, 61, 5, 2, '#d8d0c0');
    for (let k = 0; k < 5; k++) {
      const rx = (t * 25 + k * 40) % SW;
      px(c, rx, 84, 5, 3, '#3a3028');
      px(c, rx - 3, 85, 3, 1, '#3a3028');
    }
    for (let k = 0; k < 8; k++) {
      const p = (t * 0.3 + k / 8) % 1;
      px(c, 20 + k * 22, 20 + p * 50, 2, 2, '#9ab06a');
    }
  },
  quake: (c, t) => {
    c.save();
    c.translate(Math.round(Math.sin(t * 40) * 2), Math.round(Math.cos(t * 37) * 1));
    sky(c, '#8a6a4a', '#a8886a', 60);
    castleBg(c, 70, 30, '#6a5a4a');
    ground(c, 70, '#6a5038', '#5a4028');
    for (let k = 0; k < 6; k++) px(c, 40 + k * 20 + Math.sin(k) * 6, 72 + k * 3, 14, 1, INK);
    for (let k = 0; k < 10; k++) {
      const p = (t * 0.8 + k / 10) % 1;
      px(c, 60 + k * 8, 20 + p * 60, 3, 3, '#8a8078');
    }
    smoke(c, 90, 40, t, 14, '#a89880');
    c.restore();
  },
  drought: (c, t) => {
    sky(c, '#e8b060', '#f0c878', 64);
    sun(c, 150, 18, 9, '#fff0a0', t);
    ground(c, 64, '#c8a870', '#b89058');
    for (let k = 0; k < 14; k++) {
      const x = (k * 37) % SW, y = 68 + (k * 13) % 36;
      px(c, x, y, 8, 1, '#7a5a34');
      px(c, x + 6, y + 1, 5, 1, '#7a5a34');
    }
    px(c, 40, 36, 2, 30, '#5a3e26');
    px(c, 30, 40, 10, 1, '#5a3e26');
    px(c, 42, 46, 9, 1, '#5a3e26');
    for (let y = 0; y < 60; y += 6) for (let x = 0; x < SW; x += 12) px(c, x + Math.sin(t * 4 + y) * 2, y, 6, 1, 'rgba(255,240,200,0.35)');
    person(c, 100, 50, t, { body: '#8a6440', arm: 'up', bob: 0.3 });
  },
  tempest: (c, t) => {
    SCENES.storm(c, t, {});
    waves(c, 80, t * 3, '#2f4f6a');
    px(c, 120 + Math.sin(t * 2) * 6, 70, 30, 8, '#5a3e26');
    px(c, 134 + Math.sin(t * 2) * 6, 52, 2, 20, INK);
  },
  blessing: (c, t, o) => {
    sky(c, '#c9d6e8', '#e8eef4', 64);
    ground(c, 70, '#86a04c', '#6f8a3e');
    for (let k = 0; k < 8; k++) person(c, 10 + k * 22, 58, t + k, { body: A(o), hat: 'helmet', arm: 'lance', bob: 0.4 });
    banner(c, 90, 28, A(o), t, 30);
    for (let k = 0; k < 5; k++) {
      c.fillStyle = `rgba(255,236,170,${0.3 + 0.15 * Math.sin(t * 3 + k)})`;
      c.fillRect(20 + k * 36, 0, 10, 70);
    }
    sparkles(c, t, 0, 30, SW, 40, o.god?.color ?? '#ffe07a', 30);
  },
  curse: (c, t, o) => {
    sky(c, '#3a2030', '#5a3040', 64);
    stars(c, t, 10);
    ground(c, 70, '#3d3028', '#2f241e');
    for (let k = 0; k < 8; k++) person(c, 10 + k * 22, 58, t * 0.5 + k, { body: A(o), hat: 'helmet', arm: 'down', bob: 0.2 });
    for (let k = 0; k < 6; k++) {
      const p = (t * 0.4 + k / 6) % 1;
      px(c, 20 + k * 30 + Math.sin(t + k) * 6, 60 - p * 50, 3, 3, '#8a1f2b');
    }
    px(c, 90, 10, 12, 12, '#1a1012');
    px(c, 93, 14, 2, 2, '#c8102e');
    px(c, 97, 14, 2, 2, '#c8102e');
  },
  champion: (c, t, o) => {
    SCENES.blessing(c, t, o);
    person(c, 90, 40, t, { body: '#efe4c8', hat: 'helmet', arm: 'sword', bob: 0.2 });
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + t;
      px(c, 95 + Math.cos(a) * 14, 48 + Math.sin(a) * 14, 2, 2, o.god?.color ?? '#ffe07a');
    }
  },
  sign: (c, t) => {
    sky(c, '#141428', '#2a2a48', 70);
    stars(c, t, 50);
    const cx = 40 + ((t * 10) % 140);
    for (let k = 0; k < 30; k++) px(c, cx - k * 2, 20 + k * 0.6, 2, 1, k < 4 ? '#fff6c8' : `rgba(240,220,160,${1 - k / 30})`);
    hills(c, 80, '#1a1a24', 5);
    ground(c, 80, '#1a1a24', '#141420');
    for (let k = 0; k < 4; k++) person(c, 60 + k * 16, 66, t + k, { body: '#3a3050', hat: 'hood', arm: 'up', bob: 0.3 });
  },
  dream: (c, t, o) => {
    sky(c, '#1a1030', '#2a1a48', SH);
    stars(c, t, 60);
    px(c, 30, 76, 80, 14, '#efe8d6');
    person(c, 40, 70, t, { body: o.colorA ?? '#8a1f2b', hat: 'crown', bob: 0.1 });
    for (let k = 0; k < 30; k++) {
      const a = (k / 30) * Math.PI * 2 + t * 0.4;
      px(c, 140 + Math.cos(a) * 26, 40 + Math.sin(a) * 26, 2, 2, o.god?.color ?? '#c9921e');
    }
    figure(c, 130, 16, t, o, 1);
  },
  schism: (c, t) => {
    sky(c, '#5a4a6a', '#7a6a8a', 64);
    px(c, 60, 24, 70, 46, '#c8c0a8');
    px(c, 90, 8, 10, 20, '#c8c0a8');
    for (let y = 24; y < 70; y += 3) px(c, 94 + Math.round(Math.sin(y) * 2), y, 2, 3, INK);
    ground(c, 70, '#6a6058', '#5a5048');
    person(c, 90, 46, t, { body: '#efe8d6', hat: 'hood', arm: 'up' });
    for (let k = 0; k < 10; k++) {
      const x = 6 + k * 18;
      person(c, x, 76, t + k, { body: k < 5 ? '#6d4c7a' : '#8a6440', arm: k % 2 ? 'staff' : 'up', bob: 1.2 });
      if (k % 3 === 0) fire(c, x + 9, 74, 1, t + k);
    }
  },
};

/** Silueta de un dios: túnica del color de su dominio, aura y ojos de luz. */
function figure(c: C, x: number, y: number, t: number, o: SceneOpts, s: number) {
  const col = o.god?.color ?? '#c9921e';
  const dark = shadeHex(col, 0.6), light = shadeHex(col, 1.35);
  const glow = 0.3 + 0.2 * Math.sin(t * 2);
  const P = (dx: number, dy: number, w: number, h: number, cc: string) => px(c, x + dx * s, y + dy * s, w * s, h * s, cc);
  // Aura.
  for (let r = 22; r > 6; r -= 4) {
    c.fillStyle = `rgba(255,236,180,${glow * (1 - r / 26)})`;
    c.beginPath();
    c.arc(x + 10 * s, y + 18 * s, r * s, 0, Math.PI * 2);
    c.fill();
  }
  // Halo que gira.
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + t;
    P(10 + Math.cos(a) * 7 - 0.5, 3 + Math.sin(a) * 2.5, 1, 1, '#ffe07a');
  }
  // Capa al viento.
  const wave = Math.round(Math.sin(t * 2) * 2);
  P(1 - wave / 2, 9, 3, 22, dark);
  P(16 + wave / 2, 9, 3, 22, dark);
  // Túnica con pliegues y ribete de oro.
  for (let row = 0; row < 24; row++) {
    const half = 4 + Math.floor(row / 3);
    P(10 - half, 9 + row, half * 2, 1, row % 6 === 5 ? dark : col);
  }
  for (let k = -2; k <= 2; k++) P(10 + k * 3, 14, 1, 18, dark);
  P(2, 32, 16, 2, '#c9921e');
  P(6, 15, 8, 1, '#c9921e');
  // Brazos abiertos con las manos alzadas.
  const lift = Math.round(Math.sin(t * 1.5) * 1);
  P(-3, 9 - lift, 6, 2, col);
  P(17, 9 + lift, 6, 2, col);
  P(-4, 7 - lift, 2, 2, '#f4e8d0');
  P(22, 7 + lift, 2, 2, '#f4e8d0');
  // Orbe de luz en una mano.
  c.fillStyle = `rgba(255,246,200,${0.6 + 0.3 * Math.sin(t * 4)})`;
  c.beginPath();
  c.arc(x - 3 * s, y + (5 - lift) * s, 2.5 * s, 0, Math.PI * 2);
  c.fill();
  // Cabeza: pelo, cara y ojos de luz.
  P(6, 1, 8, 2, o.god?.female ? '#3a2418' : '#5a4636');
  if (o.god?.female) {
    P(5, 2, 2, 9, '#3a2418');
    P(13, 2, 2, 9, '#3a2418');
  }
  P(7, 2, 6, 7, '#f4e8d0');
  P(8, 5, 1, 1, '#fff6c8');
  P(11, 5, 1, 1, '#fff6c8');
  if (!o.god?.female) P(7, 8, 6, 2, '#d8d0c0');
  P(9, 7, 2, 1, light);
  // Corona de rayos.
  P(6, 0, 1, 2, '#ffe07a');
  P(9, -1, 2, 2, '#ffe07a');
  P(13, 0, 1, 2, '#ffe07a');
  // El símbolo de su dominio, en la otra mano.
  if (o.god?.icon) {
    c.font = `${7 * s}px serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(o.god.icon, x + 24 * s, y + (4 + lift) * s);
  }
}

function shadeHex(hex: string, f: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (v: number) => Math.min(255, Math.max(0, Math.round(v * f)));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** La aparición de un dios: escena a pantalla completa. */
SCENES.apparition = (c, t, o) => {
  const col = o.god?.color ?? '#c9921e';
  sky(c, '#0e0a1a', '#1e1430', SH);
  stars(c, t, 70);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + t * 0.2;
    c.fillStyle = `rgba(255,230,160,${0.08 + 0.06 * Math.sin(t * 3 + k)})`;
    c.beginPath();
    c.moveTo(96, 46);
    c.lineTo(96 + Math.cos(a) * 140, 46 + Math.sin(a) * 140);
    c.lineTo(96 + Math.cos(a + 0.12) * 140, 46 + Math.sin(a + 0.12) * 140);
    c.fill();
  }
  figure(c, 76, 14 + Math.round(Math.sin(t * 1.5) * 2), t, o, 2);
  sparkles(c, t, 40, 0, 112, 100, col, 40);
  ground(c, 98, '#1a1420', '#140f1a');
  for (let k = 0; k < 6; k++) person(c, 14 + k * 30 + (k > 2 ? 20 : 0), 84, t + k, { body: '#3a3050', hat: 'hood', arm: 'up', bob: 0.2 });
};

/** Escena para cada acto divino. */
export const ACT_SCENE: Record<string, string> = {
  milagro_cosecha: 'miracle',
  milagro_curacion: 'miracle',
  bendicion_ejercito: 'blessing',
  castigo_plaga: 'plague',
  castigo_tormenta: 'tempest',
  castigo_terremoto: 'quake',
  castigo_sequia: 'drought',
  maldicion_ejercito: 'curse',
  senal: 'sign',
  sueno: 'dream',
  campeon: 'champion',
  cisma: 'schism',
};

/** Anima una escena en un canvas. Devuelve la función para pararla. */
export function playScene(canvas: HTMLCanvasElement, key: string, o: SceneOpts = {}): () => void {
  canvas.width = SW;
  canvas.height = SH;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  const scene = SCENES[key] ?? SCENES.village;
  let raf = 0;
  let stopped = false;
  const t0 = performance.now();
  let last = 0;
  const frame = (now: number) => {
    if (stopped) return;
    // A 12 fotogramas por segundo: más «pixel art» y menos gasto en el móvil.
    if (now - last > 80) {
      last = now;
      c.clearRect(0, 0, SW, SH);
      scene(c, (now - t0) / 1000, o);
      // Marco de grabado.
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.strokeRect(1, 1, SW - 2, SH - 2);
    }
    if (canvas.isConnected || now - t0 < 2000) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

export function hasScene(key: string): boolean {
  return key in SCENES;
}
