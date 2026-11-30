// Grabados de la Gaceta en pixel art: cada noticia trae una estampa según lo
// que cuenta (batalla, conquista, mar, revuelta, boda, nacimiento, muerte,
// peste, cosecha, sequía, invierno, lluvias, caravanas, mercado, levas,
// rumores, decretos, comunicados o paz), en tinta sepia sobre papel y con los
// colores de los reinos en sus estandartes.
import type { Article } from '@risk/shared';

export type Scene =
  | 'battle' | 'conquest' | 'capital' | 'naval' | 'revolt' | 'independence' | 'wedding' | 'birth' | 'death' | 'plague'
  | 'harvest' | 'drought' | 'winter' | 'rain' | 'caravan' | 'raid' | 'market' | 'recruit' | 'rumor' | 'decree'
  | 'herald' | 'crown' | 'peace' | 'captive' | 'festival' | 'pact' | 'church' | 'comet';

/** Elige la estampa por el tipo de noticia y sus palabras. */
export function sceneOf(a: Article): Scene {
  const t = `${a.title} ${a.body.join(' ')}`.toLowerCase();
  const has = (...w: string[]) => w.some((x) => t.includes(x));
  switch (a.kind) {
    case 'battle': return 'battle';
    case 'naval': return 'naval';
    case 'conquest': return has('capital') ? 'capital' : has('independiente') ? 'independence' : 'conquest';
    case 'revolt': return has('independiente') ? 'independence' : 'revolt';
    case 'recruit': return 'recruit';
    case 'rumor': return 'rumor';
    case 'propaganda': case 'communique': return 'herald';
    case 'economy': return 'market';
    case 'church': return has('muere', 'cónclave') ? 'death' : 'church';
    case 'threat': return has('vencida', 'retira') ? 'peace' : has('presagio') ? 'comet' : 'raid';
  }
  if (has('saquead', 'caravana saque', 'bandido', 'salteador')) return 'raid';
  if (has('caravana', 'ruta comercial', 'mercader')) return 'caravan';
  if (has('boda', 'casan', 'matrimonio')) return 'wedding';
  if (has('nace', 'nacimiento', 'heredero')) return has('muere') ? 'death' : 'birth';
  if (has('muere', 'muerte', 'fallece', 'funeral')) return 'death';
  if (has('peste', 'fiebre', 'epidemia', 'bubas')) return 'plague';
  if (has('prisionero', 'preso', 'cautiv', 'rescate')) return 'captive';
  if (has('sequía', 'sequia')) return 'drought';
  if (has('invierno', 'nieve', 'helad')) return 'winter';
  if (has('lluvia', 'crecida', 'inundac')) return 'rain';
  if (has('cosecha', 'granero', 'abundante', 'próspero', 'prospero')) return 'harvest';
  if (has('festival', 'fiesta', 'banquete', 'torneo', 'feria')) return 'festival';
  if (has('cometa', 'eclipse', 'estrella', 'astrólog')) return 'comet';
  if (has('predicador', 'obispo', 'iglesia', 'cruzada', 'catedral', 'hereje', 'templo', 'anatema', 'sacerdote', 'guerra santa', 'fe ')) return 'church';
  if (has('pacto', 'alianza', 'firman', 'tratado', 'paz')) return has('paz', 'calma') ? 'peace' : 'pact';
  if (has('rey', 'reina', 'corona', 'corte', 'trono')) return 'crown';
  if (a.kind === 'decree') return 'decree';
  if (a.kind === 'master' || a.kind === 'chronicle') return has('paz', 'calma', 'silencio') ? 'peace' : 'crown';
  return 'peace';
}

const PAPER = '#efe4c8', INK = '#2a1f16', MID = '#8a6a44', LIGHT = '#c9b48a', SHADE = '#a8906a';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Pinta la estampa en un lienzo de `w`×`h` píxeles (se muestra ampliado y
 * pixelado). `colors` son los colores de los reinos de la noticia.
 */
export function drawEngraving(canvas: HTMLCanvasElement, scene: Scene, key: string, colors: string[], w = 120, h = 64) {
  // La escena se compone a tamaño base y luego se pasa a doble resolución con
  // acabado de grabado: sombreado a plumilla, grano del papel, viñeta y marco.
  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const c = base.getContext('2d')!;
  const r = rng(seedOf(key));
  const px = (x: number, y: number, ww = 1, hh = 1, col = INK) => {
    c.fillStyle = col;
    c.fillRect(Math.round(x), Math.round(y), ww, hh);
  };
  const colA = colors[0] ?? '#8a1f2b', colB = colors[1] ?? '#3f6fa0';
  const ground = Math.round(h * 0.72);

  // Papel y cielo grabado: rayas horizontales que se aclaran hacia el horizonte.
  px(0, 0, w, h, PAPER);
  for (let y = 0; y < ground - 6; y += 2) {
    const dens = 1 - y / ground;
    for (let x = (y / 2) % 3; x < w; x += 3 + Math.floor((1 - dens) * 6)) px(x, y, 2, 1, LIGHT);
  }
  const sun = (x: number, y: number, rays = true) => {
    for (let a = 0; a < Math.PI * 2; a += 0.05) px(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 1, 1, INK);
    if (rays) for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) for (let d = 7; d < 11; d++) px(x + Math.cos(a) * d, y + Math.sin(a) * d, 1, 1, MID);
  };
  const hills = () => {
    for (let x = 0; x < w; x++) {
      const y = ground - 6 - Math.round(Math.sin(x / 13 + r() * 0.2) * 3 + Math.sin(x / 5.3) * 1.5);
      px(x, y, 1, 1, INK);
      for (let yy = y + 1; yy < ground; yy++) if ((x + yy) % 4 === 0) px(x, yy, 1, 1, SHADE);
    }
  };
  const groundLine = () => {
    px(0, ground, w, 1, INK);
    for (let y = ground + 1; y < h; y++) for (let x = (y % 2) * 2; x < w; x += 4) px(x, y, 1, 1, SHADE);
  };
  const flag = (x: number, y: number, col: string, flip = false) => {
    px(x, y, 1, 14, INK);
    px(flip ? x - 8 : x + 1, y, 8, 5, INK);
    px(flip ? x - 7 : x + 2, y + 1, 6, 3, col);
  };
  const soldier = (x: number, y: number, col: string, pike = true, flip = false) => {
    px(x + 1, y, 2, 2, INK);
    px(x, y + 2, 4, 4, INK);
    px(x + 1, y + 3, 2, 2, col);
    px(x, y + 6, 1, 3, INK);
    px(x + 3, y + 6, 1, 3, INK);
    if (pike) px(flip ? x - 1 : x + 4, y - 5, 1, 12, INK);
  };
  const castle = (x: number, y: number, col: string, burning = false, wd = 30) => {
    px(x, y, wd, ground - y, INK);
    px(x + 1, y + 1, wd - 2, ground - y - 1, LIGHT);
    for (let k = 0; k < wd; k += 4) px(x + k, y - 2, 2, 2, INK);
    for (const tx of [x - 3, x + wd - 4]) {
      px(tx, y - 8, 7, ground - y + 8, INK);
      px(tx + 1, y - 7, 5, ground - y + 6, PAPER);
      for (let k = 0; k < 7; k += 3) px(tx + k, y - 10, 2, 2, INK);
    }
    px(x + wd / 2 - 3, ground - 8, 6, 8, INK);
    for (let k = 0; k < 3; k++) px(x + 5 + k * 8, y + 5, 2, 3, INK);
    flag(x + wd / 2, y - 16, col);
    if (burning) smoke(x + wd / 2, y - 4, 4);
  };
  const smoke = (x: number, y: number, n: number) => {
    for (let k = 0; k < n * 6; k++) {
      const sx = x + (r() - 0.5) * 10 + k * 0.6, sy = y - k * 1.6;
      px(sx, sy, 2 + Math.floor(r() * 3), 2, k % 3 ? MID : SHADE);
    }
    for (let k = 0; k < n; k++) px(x - 3 + r() * 6, y + 2 - r() * 4, 2, 3, '#c8572a');
  };
  const person = (x: number, y: number, col = INK, dress = false) => {
    px(x + 1, y, 2, 2, INK);
    if (dress) {
      px(x, y + 2, 4, 3, col);
      px(x - 1, y + 5, 6, 4, col);
      px(x - 1, y + 5, 6, 1, INK);
    } else {
      px(x, y + 2, 4, 4, col);
      px(x, y + 6, 1, 3, INK);
      px(x + 3, y + 6, 1, 3, INK);
    }
  };
  const crown = (x: number, y: number, s = 1) => {
    px(x, y + 4 * s, 12 * s, 4 * s, INK);
    px(x + s, y + 5 * s, 10 * s, 2 * s, '#c9921e');
    for (const k of [0, 5, 10]) {
      px(x + k * s, y, 2 * s, 5 * s, INK);
      px(x + k * s, y + s, 2 * s, 3 * s, '#c9921e');
    }
  };
  const ship = (x: number, y: number, col: string, burning = false) => {
    px(x, y + 8, 22, 4, INK);
    px(x + 2, y + 9, 18, 2, MID);
    px(x + 10, y - 8, 1, 16, INK);
    px(x + 4, y - 6, 6, 10, PAPER);
    px(x + 4, y - 6, 6, 10, PAPER);
    for (let k = 0; k < 10; k++) px(x + 4, y - 6 + k, 1, 1, INK);
    px(x + 11, y - 4, 6, 8, PAPER);
    px(x + 17, y - 4, 1, 8, INK);
    px(x + 10, y - 10, 5, 2, col);
    if (burning) smoke(x + 12, y - 8, 3);
  };
  const waves = (y0: number) => {
    for (let y = y0; y < h; y += 3) for (let x = (y % 6); x < w; x += 6) {
      px(x, y, 3, 1, INK);
      px(x + 1, y - 1, 1, 1, MID);
    }
  };
  const wheat = (x: number, y: number) => {
    px(x + 2, y, 1, 10, MID);
    for (let k = 0; k < 4; k++) {
      px(x + 1, y + k * 2, 1, 1, '#c9921e');
      px(x + 3, y + k * 2 + 1, 1, 1, '#c9921e');
    }
  };
  const scroll = (x: number, y: number, ww: number, hh: number) => {
    px(x, y, ww, hh, INK);
    px(x + 1, y + 1, ww - 2, hh - 2, '#f7efd9');
    px(x - 2, y - 1, 3, hh + 2, INK);
    px(x + ww - 1, y - 1, 3, hh + 2, INK);
    for (let k = 3; k < hh - 3; k += 3) px(x + 4, y + k, ww - 8 - (k % 6), 1, MID);
  };
  const seal = (x: number, y: number) => {
    for (let a = 0; a < Math.PI * 2; a += 0.3) px(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2, 2, '#8a1f2b');
    px(x - 1, y - 1, 3, 3, '#5a1414');
  };
  const coins = (x: number, y: number, n: number) => {
    for (let k = 0; k < n; k++) {
      px(x + k * 3, y - k * 2, 6, 2, INK);
      px(x + k * 3 + 1, y - k * 2, 4, 1, '#c9921e');
    }
  };

  switch (scene) {
    case 'comet': {
      for (let y = 0; y < ground - 6; y += 2) for (let x = (y % 4); x < w; x += 4) px(x, y, 1, 1, SHADE);
      for (let k = 0; k < 30; k++) px(r() * w, r() * (ground - 10), 1, 1, INK);
      // Cometa con su cola cruzando el cielo y astrólogos mirando.
      for (let k = 0; k < 40; k++) px(30 + k * 1.6, 10 + k * 0.5 + (r() - 0.5) * 3, 2, 1, k < 6 ? INK : MID);
      px(26, 8, 5, 5, INK);
      px(27, 9, 3, 3, '#ffd27a');
      hills();
      groundLine();
      person(w - 30, ground - 9, MID);
      person(w - 20, ground - 9, MID);
      px(w - 26, ground - 14, 8, 2, INK);
      break;
    }
    case 'church': {
      groundLine();
      sun(w - 16, 12);
      const cx = w / 2;
      px(cx - 20, ground - 24, 40, 24, INK);
      px(cx - 19, ground - 23, 38, 23, LIGHT);
      px(cx - 6, ground - 44, 12, 22, INK);
      px(cx - 5, ground - 43, 10, 20, PAPER);
      px(cx - 1, ground - 54, 2, 11, INK);
      px(cx - 4, ground - 51, 8, 2, INK);
      for (let a = 0; a < Math.PI * 2; a += 0.4) px(cx + Math.cos(a) * 3, ground - 34 + Math.sin(a) * 3, 1, 1, INK);
      px(cx - 4, ground - 12, 8, 12, INK);
      for (let k = 0; k < 7; k++) person(6 + k * 6, ground - 9, k % 2 ? MID : INK, k % 3 === 0);
      person(cx + 26, ground - 13, INK);
      px(cx + 24, ground - 4, 10, 4, INK);
      break;
    }
    case 'battle': {
      hills();
      groundLine();
      sun(w - 18, 12, false);
      // Dos filas de soldados que chocan en el centro, con humo de pólvora.
      const n = Math.floor(w / 20);
      for (let k = 0; k < n; k++) soldier(8 + k * 7, ground - 9 - (k % 2), colA);
      for (let k = 0; k < n; k++) soldier(w - 14 - k * 7, ground - 9 - (k % 2), colB, true, true);
      for (let k = 0; k < Math.floor(n / 2); k++) soldier(12 + k * 9, ground - 3, colA);
      for (let k = 0; k < Math.floor(n / 2); k++) soldier(w - 18 - k * 9, ground - 3, colB, true, true);
      flag(24, ground - 26, colA);
      flag(w - 24, ground - 26, colB, true);
      smoke(w / 2, ground - 10, 5);
      for (let k = 0; k < 8; k++) px(w / 2 - 8 + r() * 16, ground - 20 + r() * 14, 1, 1, '#ffd27a');
      break;
    }
    case 'conquest':
    case 'capital': {
      hills();
      groundLine();
      castle(w / 2 - 15, ground - 26, colA, scene === 'capital', 30);
      for (let k = 0; k < 4; k++) soldier(10 + k * 7, ground - 9, colA);
      flag(w - 20, ground - 22, colA);
      if (scene === 'capital') smoke(w / 2 - 10, ground - 30, 3);
      break;
    }
    case 'independence':
    case 'revolt': {
      hills();
      groundLine();
      // Turba con horcas y antorchas ante un palacio.
      castle(w - 40, ground - 22, colA, true, 26);
      for (let k = 0; k < 9; k++) {
        const x = 6 + k * 6, y = ground - 9 - (k % 2);
        person(x, y, MID);
        px(x + 4, y - 6, 1, 10, INK);
        if (k % 3 === 0) {
          px(x + 3, y - 9, 3, 3, '#c8572a');
          px(x + 4, y - 11, 1, 2, '#ffd27a');
        } else {
          px(x + 3, y - 7, 1, 2, INK);
          px(x + 5, y - 7, 1, 2, INK);
        }
      }
      if (scene === 'independence') flag(18, ground - 32, colB);
      break;
    }
    case 'naval': {
      sun(20, 12);
      waves(ground - 8);
      ship(14, ground - 18, colA);
      ship(w - 40, ground - 16, colB, true);
      for (let k = 0; k < 5; k++) px(w / 2 - 6 + r() * 12, ground - 18 + r() * 8, 3, 2, SHADE);
      break;
    }
    case 'wedding': {
      groundLine();
      // Iglesia con campanas, novios y lluvia de pétalos.
      px(w / 2 - 14, ground - 26, 28, 26, INK);
      px(w / 2 - 13, ground - 25, 26, 25, LIGHT);
      px(w / 2 - 4, ground - 44, 8, 20, INK);
      px(w / 2 - 3, ground - 43, 6, 18, PAPER);
      px(w / 2 - 1, ground - 50, 2, 7, INK);
      px(w / 2 - 3, ground - 48, 6, 2, INK);
      px(w / 2 - 4, ground - 10, 8, 10, INK);
      person(w / 2 - 22, ground - 9, colA);
      person(w / 2 + 18, ground - 9, colB, true);
      for (let k = 0; k < 18; k++) px(r() * w, r() * (ground - 4), 1, 1, k % 2 ? '#c8574a' : '#e8d870');
      break;
    }
    case 'birth': {
      groundLine();
      sun(w / 2, 14);
      // Cuna con el escudo del reino.
      px(w / 2 - 14, ground - 12, 28, 10, INK);
      px(w / 2 - 13, ground - 11, 26, 8, '#9b7246');
      px(w / 2 - 5, ground - 16, 10, 6, PAPER);
      px(w / 2 - 2, ground - 15, 3, 3, INK);
      px(w / 2 - 16, ground - 2, 32, 2, INK);
      crown(w / 2 - 6, ground - 30);
      for (let k = 0; k < 2; k++) person(w / 2 + (k ? 22 : -26), ground - 9, k ? colA : MID, k === 1);
      break;
    }
    case 'death': {
      groundLine();
      // Cortejo fúnebre: ataúd con corona y gente de luto.
      for (let y = 0; y < ground - 6; y += 2) for (let x = (y % 4); x < w; x += 4) px(x, y, 1, 1, SHADE);
      px(w / 2 - 18, ground - 10, 36, 8, INK);
      px(w / 2 - 17, ground - 9, 34, 6, '#5a3e26');
      crown(w / 2 - 6, ground - 18);
      for (let k = 0; k < 5; k++) person(8 + k * 8, ground - 9, INK);
      px(w - 20, ground - 24, 2, 24, INK);
      px(w - 25, ground - 19, 12, 2, INK);
      break;
    }
    case 'plague': {
      groundLine();
      for (let y = 0; y < ground - 6; y += 2) for (let x = (y % 4); x < w; x += 5) px(x, y, 1, 1, SHADE);
      // Médico de la peste con su máscara de pico, cruz en la puerta y ratas.
      px(20, ground - 22, 26, 22, INK);
      px(21, ground - 21, 24, 21, LIGHT);
      px(28, ground - 12, 8, 12, INK);
      px(31, ground - 11, 2, 9, '#8a1f2b');
      px(29, ground - 8, 6, 2, '#8a1f2b');
      const dx = w - 40;
      px(dx, ground - 18, 6, 18, INK);
      px(dx - 2, ground - 22, 10, 4, INK);
      px(dx + 6, ground - 17, 6, 2, INK);
      px(dx + 2, ground - 16, 2, 2, PAPER);
      for (let k = 0; k < 3; k++) {
        const rx = 52 + k * 10;
        px(rx, ground - 3, 5, 3, INK);
        px(rx - 3, ground - 2, 3, 1, INK);
      }
      break;
    }
    case 'harvest': {
      sun(w - 20, 13);
      groundLine();
      for (let k = 0; k < 14; k++) wheat(6 + k * 8, ground - 10);
      // Carro de heno.
      px(w / 2 - 12, ground - 14, 24, 8, INK);
      px(w / 2 - 11, ground - 13, 22, 6, '#e3c766');
      px(w / 2 - 9, ground - 6, 4, 4, INK);
      px(w / 2 + 5, ground - 6, 4, 4, INK);
      person(w / 2 + 16, ground - 9, MID);
      break;
    }
    case 'drought': {
      sun(w / 2, 14);
      sun(w / 2, 14);
      groundLine();
      // Tierra agrietada y un árbol seco.
      for (let k = 0; k < 18; k++) {
        const x = r() * w, y = ground + 2 + r() * (h - ground - 3);
        px(x, y, 4, 1, INK);
        px(x + 3, y + 1, 3, 1, INK);
      }
      px(18, ground - 20, 2, 20, INK);
      px(12, ground - 18, 7, 1, INK);
      px(20, ground - 14, 6, 1, INK);
      px(14, ground - 22, 1, 4, INK);
      px(w - 24, ground - 4, 8, 4, INK);
      px(w - 23, ground - 3, 6, 2, PAPER);
      break;
    }
    case 'winter': {
      hills();
      groundLine();
      px(0, ground + 1, w, h - ground - 1, '#f7f4ec');
      for (let k = 0; k < 4; k++) {
        const x = 12 + k * 26;
        for (let row = 0; row < 12; row++) px(x - Math.floor(row / 2), ground - 14 + row, Math.floor(row / 2) * 2 + 1, 1, row % 3 ? INK : MID);
        px(x - 1, ground - 15, 3, 2, PAPER);
      }
      for (let k = 0; k < 40; k++) px(r() * w, r() * ground, 1, 1, k % 2 ? MID : INK);
      break;
    }
    case 'rain': {
      hills();
      groundLine();
      for (let k = 0; k < 6; k++) {
        const cx = 10 + k * 20;
        px(cx, 6, 16, 6, INK);
        px(cx + 1, 7, 14, 4, SHADE);
      }
      for (let k = 0; k < 60; k++) {
        const x = r() * w, y = 14 + r() * (ground - 14);
        px(x, y, 1, 3, MID);
      }
      px(0, ground + 3, w, 2, '#4f7fa8');
      break;
    }
    case 'caravan':
    case 'raid': {
      hills();
      groundLine();
      sun(w - 16, 12, scene === 'caravan');
      // Carromatos por el camino; en el asalto, bandidos y un carro ardiendo.
      for (let k = 0; k < 3; k++) {
        const x = 10 + k * 32;
        px(x, ground - 12, 16, 9, INK);
        px(x + 1, ground - 13, 14, 6, '#efe8d6');
        px(x + 2, ground - 4, 3, 3, INK);
        px(x + 11, ground - 4, 3, 3, INK);
        px(x + 16, ground - 9, 8, 5, INK);
        px(x + 17, ground - 8, 6, 3, '#6e4a2e');
      }
      if (scene === 'raid') {
        smoke(42, ground - 14, 4);
        for (let k = 0; k < 3; k++) soldier(w - 30 + k * 7, ground - 9, colA, true, true);
      }
      break;
    }
    case 'market': {
      groundLine();
      // Puestos con toldos a rayas, monedas y una balanza.
      for (let k = 0; k < 3; k++) {
        const x = 8 + k * 36;
        px(x, ground - 20, 26, 4, INK);
        for (let s = 0; s < 26; s += 4) px(x + s, ground - 19, 2, 3, k % 2 ? '#c8574a' : '#3f6fa0');
        px(x, ground - 16, 1, 16, INK);
        px(x + 25, ground - 16, 1, 16, INK);
        px(x + 2, ground - 8, 22, 6, '#9b7246');
      }
      coins(w / 2 - 6, ground - 26, 4);
      break;
    }
    case 'recruit': {
      groundLine();
      castle(w - 38, ground - 22, colA, false, 26);
      // Fila de reclutas tras un sargento con tambor.
      for (let k = 0; k < 8; k++) soldier(6 + k * 8, ground - 9, colA, k > 0);
      px(4, ground - 6, 5, 4, '#c8574a');
      px(4, ground - 6, 5, 1, INK);
      break;
    }
    case 'rumor': {
      // Pluma, tintero y dos que cuchichean.
      px(0, 0, w, h, PAPER);
      scroll(14, 12, 44, 36);
      px(70, 34, 10, 12, INK);
      px(71, 35, 8, 10, '#1b120b');
      for (let k = 0; k < 18; k++) px(76 + k, 34 - k * 1.4, 2, 1, INK);
      for (let k = 0; k < 10; k++) px(84 + k, 22 - k * 1.2, 3, 1, MID);
      person(w - 26, ground - 9, MID);
      person(w - 16, ground - 9, MID, true);
      px(w - 21, ground - 12, 2, 1, INK);
      groundLine();
      break;
    }
    case 'decree':
    case 'herald': {
      groundLine();
      if (scene === 'herald') {
        // Heraldo con trompeta y estandarte.
        person(w / 2 - 20, ground - 9, colA);
        for (let k = 0; k < 10; k++) px(w / 2 - 16 + k, ground - 8 - Math.floor(k / 3), 1, 1, '#c9921e');
        px(w / 2 - 7, ground - 12, 3, 4, '#c9921e');
        flag(w / 2 - 22, ground - 26, colA);
      }
      scroll(scene === 'herald' ? w / 2 + 4 : w / 2 - 24, 10, 48, 34);
      seal(scene === 'herald' ? w / 2 + 44 : w / 2 + 16, 40);
      break;
    }
    case 'captive': {
      groundLine();
      castle(w / 2 - 15, ground - 30, colB, false, 30);
      // Rejas de la mazmorra con una corona detrás.
      px(w / 2 - 8, ground - 16, 16, 12, INK);
      px(w / 2 - 7, ground - 15, 14, 10, '#1b120b');
      crown(w / 2 - 6, ground - 14);
      for (let k = 0; k < 5; k++) px(w / 2 - 7 + k * 3, ground - 15, 1, 10, MID);
      break;
    }
    case 'festival': {
      groundLine();
      // Banderolas, mesa del banquete y gente bailando.
      for (let x = 0; x < w; x += 6) {
        const y = 10 + Math.round(Math.sin(x / 12) * 3);
        px(x, y, 1, 1, INK);
        px(x + 2, y + 1, 3, 3, x % 12 ? colA : colB);
      }
      px(w / 2 - 24, ground - 8, 48, 3, INK);
      px(w / 2 - 22, ground - 5, 2, 5, INK);
      px(w / 2 + 20, ground - 5, 2, 5, INK);
      for (let k = 0; k < 6; k++) px(w / 2 - 20 + k * 8, ground - 11, 3, 3, k % 2 ? '#c8574a' : '#c9921e');
      for (let k = 0; k < 5; k++) person(8 + k * 22, ground - 9 - (k % 2) * 2, k % 2 ? colA : MID, k % 2 === 1);
      break;
    }
    case 'pact': {
      groundLine();
      // Dos manos que se estrechan sobre un pergamino con dos sellos.
      scroll(w / 2 - 26, 22, 52, 24);
      seal(w / 2 - 14, 40);
      seal(w / 2 + 14, 40);
      flag(14, ground - 26, colA);
      flag(w - 14, ground - 26, colB, true);
      px(w / 2 - 12, 12, 10, 5, INK);
      px(w / 2 + 2, 12, 10, 5, INK);
      px(w / 2 - 11, 13, 8, 3, '#e8c39e');
      px(w / 2 + 3, 13, 8, 3, '#e8c39e');
      break;
    }
    case 'crown': {
      groundLine();
      sun(w / 2, 22);
      crown(w / 2 - 12, 12, 2);
      px(w / 2 - 16, 30, 32, 3, INK);
      px(w / 2 - 14, 33, 28, ground - 33, '#8a1f2b');
      px(w / 2 - 14, 33, 28, 2, '#c9921e');
      flag(14, ground - 26, colA);
      flag(w - 14, ground - 26, colA, true);
      break;
    }
    case 'peace':
    default: {
      sun(w - 22, 14);
      hills();
      groundLine();
      // Campo tranquilo: molino, ovejas y un pastor.
      px(22, ground - 22, 8, 22, INK);
      px(23, ground - 21, 6, 21, LIGHT);
      for (let k = -9; k <= 9; k++) {
        px(26 + k, ground - 26 + k, 1, 1, INK);
        px(26 + k, ground - 26 - k, 1, 1, INK);
      }
      for (let k = 0; k < 5; k++) {
        const x = 50 + k * 9, y = ground - 4 - (k % 2);
        px(x, y, 6, 3, INK);
        px(x + 1, y, 4, 2, PAPER);
      }
      person(w - 24, ground - 9, MID);
      px(w - 20, ground - 14, 1, 12, INK);
      break;
    }
  }
  // Nubes y pájaros en las escenas al aire libre.
  if (!['rumor', 'decree', 'herald', 'pact', 'death', 'plague', 'comet'].includes(scene)) {
    for (let k = 0; k < 2; k++) {
      const cx = 14 + r() * (w - 40), cy = 6 + r() * 10;
      for (let dx = 0; dx < 16; dx++) {
        const top = Math.round(Math.sin((dx / 16) * Math.PI) * 4);
        px(cx + dx, cy - top, 1, 1, INK);
        for (let yy = cy - top + 1; yy < cy + 1; yy++) if ((dx + yy) % 2 === 0) px(cx + dx, yy, 1, 1, LIGHT);
      }
      px(cx, cy + 1, 16, 1, INK);
    }
    if (scene !== 'naval' && scene !== 'rain' && scene !== 'winter') for (let k = 0; k < 3; k++) {
      const bx = 20 + r() * (w - 40), by = 8 + r() * 12;
      px(bx, by, 1, 1, INK);
      px(bx + 1, by + 1, 1, 1, INK);
      px(bx + 2, by, 1, 1, INK);
    }
  }
  finish(canvas, base, w, h, r);
}

/** Acabado de grabado a doble resolución. */
function finish(canvas: HTMLCanvasElement, base: HTMLCanvasElement, w: number, h: number, r: () => number) {
  const S = 2;
  canvas.width = w * S;
  canvas.height = h * S;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.drawImage(base, 0, 0, w * S, h * S);
  const img = c.getImageData(0, 0, w * S, h * S);
  const d = img.data;
  const W = w * S, H = h * S;
  const ink = [0x2a, 0x1f, 0x16];
  const lum = (i: number) => (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const L = lum(i);
      // Sombreado a plumilla: en los tonos medios y oscuros, rayas diagonales finas.
      if (L < 0.62 && L > 0.25 && (x + y) % 4 === 0) {
        d[i] = d[i] * 0.55 + ink[0] * 0.45;
        d[i + 1] = d[i + 1] * 0.55 + ink[1] * 0.45;
        d[i + 2] = d[i + 2] * 0.55 + ink[2] * 0.45;
      }
      // Viñeta: puntos de tinta más densos hacia los bordes.
      const ex = Math.min(x, W - 1 - x) / W, ey = Math.min(y, H - 1 - y) / H;
      const edge = Math.min(ex, ey);
      if (edge < 0.08 && r() < (0.08 - edge) * 6) {
        d[i] = d[i] * 0.6 + ink[0] * 0.4;
        d[i + 1] = d[i + 1] * 0.6 + ink[1] * 0.4;
        d[i + 2] = d[i + 2] * 0.6 + ink[2] * 0.4;
      }
      // Grano del papel.
      if (L > 0.8 && r() < 0.05) {
        d[i] -= 18;
        d[i + 1] -= 18;
        d[i + 2] -= 14;
      }
    }
  }
  c.putImageData(img, 0, 0);
  // Marco doble con florones en las esquinas.
  c.fillStyle = INK;
  c.fillRect(0, 0, W, 3);
  c.fillRect(0, H - 3, W, 3);
  c.fillRect(0, 0, 3, H);
  c.fillRect(W - 3, 0, 3, H);
  c.fillRect(6, 6, W - 12, 1);
  c.fillRect(6, H - 7, W - 12, 1);
  c.fillRect(6, 6, 1, H - 12);
  c.fillRect(W - 7, 6, 1, H - 12);
  for (const [cx, cy] of [[6, 6], [W - 7, 6], [6, H - 7], [W - 7, H - 7]]) {
    c.fillStyle = INK;
    c.fillRect(cx - 3, cy - 3, 7, 7);
    c.fillStyle = '#c9921e';
    c.fillRect(cx - 1, cy - 1, 3, 3);
  }
}
