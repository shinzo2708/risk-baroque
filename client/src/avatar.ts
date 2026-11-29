// Retrato del rey en pixel art 64×64, dibujado por capas con código (sin
// imágenes). Cada capa tiene varias variantes y su color; encima va el retoque
// píxel a píxel. Animaciones: respirar (reposo) y saludar.
import { AVATAR_PALETTE, AVATAR_SIZE as S, type AvatarData } from '@risk/shared';

export type AvatarFrame = 'idle0' | 'idle1' | 'wave0' | 'wave1' | 'wave2';

type RGB = [number, number, number];
const hexRgb = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const PAL = AVATAR_PALETTE.map(hexRgb);
const tone = (c: RGB, f: number): RGB => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)].map(Math.round) as RGB;
const OUTLINE: RGB = [31, 27, 36];

/** Lienzo de 64×64 con transparencia; char marca qué píxeles son del personaje (para el contorno). */
class Canvas {
  px: (RGB | null)[] = new Array(S * S).fill(null);
  char = new Uint8Array(S * S);
  dy = 0; // desplazamiento vertical del personaje (respiración)
  charMode = false;

  set(x: number, y: number, c: RGB) {
    x = Math.round(x);
    y = Math.round(y + (this.charMode ? this.dy : 0));
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    this.px[y * S + x] = c;
    if (this.charMode) this.char[y * S + x] = 1;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, shadeRight?: RGB) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d <= 1) this.set(x, y, shadeRight && x > cx + rx * 0.35 ? shadeRight : c);
      }
    }
  }
  /** Trapecio vertical: ancho w0 arriba y w1 abajo, centrado en cx. */
  trap(cx: number, y0: number, y1: number, w0: number, w1: number, c: RGB, shade?: RGB) {
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      const w = w0 + (w1 - w0) * t;
      for (let x = Math.round(cx - w / 2); x < Math.round(cx + w / 2); x++) {
        this.set(x, y, shade && x >= cx + w * 0.25 ? shade : c);
      }
    }
  }
}

/** Dibuja el retrato en un canvas del DOM, escalado a píxeles enteros. */
export function drawAvatar(target: HTMLCanvasElement, a: AvatarData, frame: AvatarFrame = 'idle0', scale = 4) {
  const cv = renderAvatar(a, frame);
  target.width = S * scale;
  target.height = S * scale;
  const ctx = target.getContext('2d')!;
  ctx.clearRect(0, 0, target.width, target.height);
  for (let i = 0; i < S * S; i++) {
    const c = cv.px[i];
    if (!c) continue;
    ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
    ctx.fillRect((i % S) * scale, Math.floor(i / S) * scale, scale, scale);
  }
}

/** Devuelve los píxeles del retrato (para pintarlo en canvas o en texturas de Phaser). */
export function avatarImageData(a: AvatarData, frame: AvatarFrame = 'idle0'): ImageData {
  const cv = renderAvatar(a, frame);
  const img = new ImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const c = cv.px[i];
    if (!c) continue;
    img.data.set([c[0], c[1], c[2], 255], i * 4);
  }
  return img;
}

function renderAvatar(a: AvatarData, frame: AvatarFrame): Canvas {
  const cv = new Canvas();
  const col = (part: keyof AvatarData['colors']) => PAL[a.colors[part]] ?? PAL[0];
  const hair = PAL[a.hairColor] ?? PAL[2];
  const skin = col('face');
  const skinD = tone(skin, 0.8);

  // --- Fondo ---
  const bg = col('background');
  const bgD = tone(bg, 0.7), bgL = tone(bg, 1.25);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let c = bg;
      switch (a.parts.background) {
        case 1: c = x < S / 2 ? bg : bgD; break;
        case 2: c = (x < S / 2) === (y < S / 2) ? bg : bgD; break;
        case 3: c = (Math.floor((x + y) / 8) + Math.floor((x - y + 64) / 8)) % 2 ? bg : bgD; break;
        case 4: c = (x * 7 + y * 13) % 53 === 0 ? bgL : bg; break;
        case 5: c = x < 10 || x > 53 ? ((x % 4 < 2) ? PAL[16] : tone(PAL[16], 0.75)) : bg; break;
      }
      cv.set(x, y, c);
    }
  }

  // --- Personaje ---
  cv.charMode = true;
  cv.dy = frame === 'idle1' ? 1 : 0;
  const body = a.parts.body;
  const shoulders = [22, 26, 32][body] ?? 26;
  const cx = 32;
  const cloth = col('clothing');
  const clothD = tone(cloth, 0.72), clothL = tone(cloth, 1.25);

  // Capa por detrás.
  const cape = col('cape'), capeD = tone(cape, 0.7);
  if (a.parts.cape === 1 || a.parts.cape === 2 || a.parts.cape === 4) {
    cv.trap(cx, 34, 63, shoulders + 6, shoulders + 18, cape, capeD);
    if (a.parts.cape === 4) cv.ellipse(cx, 20, 11, 12, capeD);
  }

  // Torso.
  cv.trap(cx, 34, 63, shoulders, shoulders + 6, cloth, clothD);
  switch (a.parts.clothing) {
    case 0: cv.rect(cx - shoulders / 2, 50, shoulders + 2, 2, PAL[2]); cv.rect(cx - 1, 50, 3, 2, PAL[20]); break; // túnica con cinturón
    case 1: for (let y = 35; y < 63; y++) cv.set(cx - shoulders / 2 + (y - 35) * 0.9, y, clothL); break; // toga
    case 2: // armadura: placas
      for (let y = 37; y < 63; y += 6) cv.rect(cx - shoulders / 2 + 1, y, shoulders, 1, tone(cloth, 1.5));
      cv.rect(cx - 1, 35, 2, 28, tone(cloth, 1.4));
      break;
    case 3: for (let y = 38; y < 62; y += 4) cv.set(cx, y, PAL[20]); cv.rect(cx - shoulders / 2, 35, shoulders, 2, clothL); break; // jubón
    case 4: cv.trap(cx, 34, 40, 8, 4, skin); cv.rect(cx - shoulders / 2, 41, shoulders + 1, 1, PAL[7]); break; // vestido escotado
    case 5: cv.trap(cx, 33, 38, shoulders + 4, shoulders + 2, PAL[7]); for (let x = cx - shoulders / 2; x < cx + shoulders / 2; x += 3) cv.set(x, 36, PAL[1]); break; // piel
    case 6: for (let y = 35; y < 63; y++) { cv.set(cx - shoulders / 2 + 2 + (y - 35) * 0.7, y, PAL[20]); cv.set(cx - shoulders / 2 + 3 + (y - 35) * 0.7, y, PAL[21]); } break; // banda
    case 7: for (let y = 35; y < 63; y++) for (let x = Math.round(cx - shoulders / 2); x < cx + shoulders / 2; x++) if ((x + y) % 2 === 0) cv.set(x, y, tone(cloth, 1.35)); break; // malla
  }
  if (a.parts.cape === 3) cv.trap(cx, 33, 41, shoulders + 4, shoulders + 8, cape, capeD); // esclavina
  if (a.parts.cape === 2) { // cuello de armiño
    cv.trap(cx, 33, 37, shoulders + 6, shoulders + 8, PAL[7]);
    for (let x = cx - shoulders / 2 - 2; x < cx + shoulders / 2 + 2; x += 4) cv.set(x, 35, PAL[0]);
  }

  // Brazo con el objeto (a la izquierda del dibujo).
  const armX = cx - shoulders / 2 - 2;
  cv.rect(armX - 1, 36, 4, 12, clothD);
  cv.ellipse(armX + 1, 49, 2.5, 2.5, skin);
  // Brazo que saluda (a la derecha).
  const armR = cx + shoulders / 2 - 1;
  if (frame.startsWith('wave')) {
    const hy = frame === 'wave1' ? 24 : frame === 'wave2' ? 22 : 30;
    const hx = frame === 'wave2' ? armR + 7 : armR + 5;
    for (let t = 0; t <= 1; t += 0.08) cv.rect(armR + (hx - armR) * t, 37 + (hy - 37) * t, 4, 3, clothD);
    cv.ellipse(hx + 2, hy - 1, 2.5, 3, skin);
  } else {
    cv.rect(armR, 36, 4, 12, clothD);
    cv.ellipse(armR + 2, 49, 2.5, 2.5, skin);
  }

  // Cuello y cabeza.
  cv.rect(cx - 3, 29, 6, 6, skinD);
  cv.ellipse(cx, 21, 8, 9.5, skin, skinD);
  cv.set(cx - 9, 21, skinD); cv.set(cx + 8, 21, skinD); // orejas

  // Joyas.
  const jew = col('jewelry');
  switch (a.parts.jewelry) {
    case 1: for (let x = cx - 5; x <= cx + 5; x += 2) cv.set(x, 35 + Math.abs(x - cx) * -0.2 + 1, jew); break;
    case 2: for (let x = cx - 4; x <= cx + 4; x++) cv.set(x, 34 + Math.round(Math.abs(x - cx) * 0.3), jew); cv.ellipse(cx, 40, 2, 2, jew, tone(jew, 0.7)); break;
    case 3: cv.set(cx - 9, 24, jew); cv.set(cx - 9, 25, jew); cv.set(cx + 8, 24, jew); cv.set(cx + 8, 25, jew); break;
    case 4: for (let x = cx - shoulders / 2 + 1; x < cx + shoulders / 2; x++) cv.set(x, 36 + Math.round(((x - cx) / shoulders) ** 2 * 12), (x % 2 ? jew : tone(jew, 0.7))); break;
  }

  // Cara.
  const eye = PAL[1];
  const ey = 21;
  const eyes = () => { cv.rect(cx - 5, ey, 2, 2, eye); cv.rect(cx + 3, ey, 2, 2, eye); };
  switch (a.parts.face) {
    case 0: eyes(); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 1: eyes(); cv.rect(cx - 6, ey - 2, 3, 1, hair); cv.rect(cx + 3, ey - 2, 3, 1, hair); cv.set(cx - 3, ey - 1, hair); cv.set(cx + 3, ey - 1, hair); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.55)); break;
    case 2: cv.rect(cx - 5, ey, 2, 1, eye); cv.rect(cx + 3, ey, 2, 1, eye); cv.set(cx - 3, 26, tone(skin, 0.55)); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.55)); cv.set(cx + 2, 26, tone(skin, 0.55)); break;
    case 3: cv.rect(cx - 6, ey, 3, 1, eye); cv.rect(cx + 3, ey, 3, 1, eye); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 4: cv.rect(cx - 5, ey, 2, 2, eye); cv.rect(cx + 2, ey - 1, 4, 4, PAL[0]); for (let x = cx - 8; x <= cx + 8; x++) cv.set(x, ey - 3 + Math.round((x - cx) * 0.15), PAL[0]); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 5: eyes(); for (let k = 0; k < 5; k++) cv.set(cx - 6 + k, 22 + k, PAL[16]); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
  }
  cv.set(cx, 24, skinD); cv.set(cx, 25, skinD); // nariz

  // Barba.
  const hairD = tone(hair, 0.75);
  switch (a.parts.beard) {
    case 1: for (let x = cx - 6; x <= cx + 6; x += 2) cv.set(x, 27 + (Math.abs(x - cx) < 4 ? 2 : 0), hairD); break;
    case 2: cv.rect(cx - 4, 26, 3, 1, hair); cv.rect(cx + 1, 26, 3, 1, hair); cv.set(cx - 5, 27, hair); cv.set(cx + 4, 27, hair); break;
    case 3: cv.rect(cx - 2, 28, 4, 4, hair); cv.rect(cx - 3, 26, 6, 1, hair); break;
    case 4: cv.trap(cx, 25, 31, 15, 9, hair, hairD); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 5: cv.trap(cx, 25, 40, 15, 5, hair, hairD); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 6: cv.trap(cx, 25, 32, 15, 9, hair, hairD); cv.rect(cx - 4, 33, 2, 4, hair); cv.rect(cx + 2, 33, 2, 4, hair); cv.rect(cx - 2, 27, 4, 1, tone(skin, 0.6)); break;
    case 7: cv.rect(cx - 8, 20, 2, 8, hair); cv.rect(cx + 6, 20, 2, 8, hair); break;
  }

  // Pelo.
  const cap = (to: number) => { for (let y = 10; y <= to; y++) for (let x = cx - 9; x <= cx + 8; x++) { const d = ((x - cx) / 9) ** 2 + ((y - 20) / 10) ** 2; if (d <= 1 && (y < 16 || x < cx - 6 || x > cx + 6)) cv.set(x, y, x > cx + 3 ? hairD : hair); } };
  switch (a.parts.hair) {
    case 0: cv.set(cx - 3, 14, tone(skin, 1.2)); break;
    case 1: cap(18); break;
    case 2: cap(20); cv.rect(cx - 10, 18, 3, 18, hair); cv.rect(cx + 7, 18, 3, 18, hairD); break;
    case 3: cap(18); for (let x = cx - 9; x <= cx + 9; x += 2) cv.set(x, 11 + (x % 4 === 0 ? 0 : 1), hairD); break;
    case 4: cap(18); cv.rect(cx + 8, 14, 3, 3, hair); cv.rect(cx + 9, 17, 2, 12, hairD); break;
    case 5: // melena: volumen alrededor de la cabeza, sin tapar la cara ni la barba
      for (let y = 9; y <= 35; y++) {
        for (let x = cx - 13; x <= cx + 13; x++) {
          const out = ((x - cx) / 13) ** 2 + ((y - 22) / 13) ** 2 <= 1;
          const face = ((x - cx) / 8.5) ** 2 + ((y - 21) / 10) ** 2 <= 1 && y >= 15;
          const chin = y > 26 && Math.abs(x - cx) < 9;
          if (out && !face && !chin) cv.set(x, y, x > cx + 4 ? hairD : hair);
        }
      }
      cap(17);
      break;
    case 6: cap(19); for (let y = 20; y < 42; y++) { cv.set(cx - 9 + (y % 2), y, hair); cv.set(cx + 8 - (y % 2), y, hairD); } break;
    case 7: cap(19); cv.rect(cx - 10, 17, 3, 10, hair); cv.rect(cx + 7, 17, 3, 10, hairD); break;
    case 8: cap(20); for (let y = 18; y < 38; y++) { cv.set(cx - 10 + ((y >> 2) % 2), y, hair); cv.set(cx - 9 + ((y >> 2) % 2), y, hair); cv.set(cx + 8 - ((y >> 2) % 2), y, hairD); cv.set(cx + 9 - ((y >> 2) % 2), y, hairD); } break;
    case 9: for (let y = 14; y <= 19; y++) { cv.set(cx - 9, y, hair); cv.set(cx - 8, y, hair); cv.set(cx + 7, y, hairD); cv.set(cx + 8, y, hairD); } cv.rect(cx - 7, 13, 14, 1, hair); break;
  }

  // Corona o tocado.
  const hw = col('headwear');
  const hwD = tone(hw, 0.7), hwL = tone(hw, 1.3);
  const gem = PAL[17], gem2 = PAL[25];
  switch (a.parts.headwear) {
    case 1: cv.rect(cx - 9, 10, 18, 3, hw); for (const x of [cx - 9, cx - 1, cx + 7]) cv.rect(x, 7, 2, 3, hw); cv.set(cx, 11, gem); break;
    case 2: cv.rect(cx - 9, 10, 18, 3, hw); for (const x of [cx - 9, cx - 4, cx + 1, cx + 6]) { cv.rect(x, 4, 3, 6, hw); cv.set(x + 1, 3, hwL); } cv.set(cx - 5, 11, gem); cv.set(cx + 4, 11, gem2); break;
    case 3: cv.rect(cx - 9, 13, 18, 1, hw); cv.rect(cx - 1, 12, 2, 2, gem2); break;
    case 4: for (let x = cx - 8; x <= cx + 8; x++) cv.set(x, 12 - Math.round((8 - Math.abs(x - cx)) * 0.4), hw); cv.rect(cx - 1, 6, 2, 3, hwL); cv.set(cx, 8, gem); break;
    case 5: cv.rect(cx - 9, 10, 18, 3, hw); cv.ellipse(cx, 8, 7, 4, gem, tone(gem, 0.7)); cv.rect(cx - 1, 2, 2, 5, hw); cv.rect(cx - 2, 3, 4, 1, hw); for (const x of [cx - 9, cx + 7]) cv.rect(x, 7, 2, 3, hw); break;
    case 6: cv.ellipse(cx, 11, 11, 6, hw, hwD); for (let x = cx - 10; x <= cx + 10; x += 3) cv.set(x, 12, hwL); cv.rect(cx - 1, 9, 2, 2, gem); break;
    case 7: cv.ellipse(cx, 15, 10, 8, hw, hwD); for (let y = 8; y < 24; y++) if (y > 14) cv.set(cx, y, hw); cv.rect(cx - 10, 17, 2, 7, hwD); cv.rect(cx + 8, 17, 2, 7, hwD); cv.rect(cx - 1, 20, 2, 6, hw); break;
    case 8: for (let y = 9; y < 33; y++) for (let x = cx - 12; x <= cx + 12; x++) { const d = ((x - cx) / 12) ** 2 + ((y - 20) / 12) ** 2; const inner = ((x - cx) / 8.5) ** 2 + ((y - 22) / 9.5) ** 2; if (d <= 1 && inner > 1) cv.set(x, y, x > cx + 4 ? hwD : hw); } break;
    case 9: for (let x = cx - 9; x <= cx + 9; x++) if (x % 2 === 0) { cv.set(x, 12, PAL[23]); cv.set(x + 1, 11, PAL[24]); } break;
  }

  // Objeto en la mano (izquierda del dibujo).
  const it = col('item'), itD = tone(it, 0.7);
  const hx = armX + 1, hy = 49;
  switch (a.parts.item) {
    case 1: cv.rect(hx, hy - 18, 2, 24, itD); cv.ellipse(hx + 1, hy - 20, 2.5, 2.5, it); cv.set(hx + 1, hy - 21, gem); break;
    case 2: cv.rect(hx, hy - 22, 2, 20, PAL[15]); cv.set(hx, hy - 23, PAL[7]); cv.rect(hx - 2, hy - 2, 6, 2, it); cv.rect(hx, hy, 2, 4, itD); break;
    case 3: cv.ellipse(hx + 1, hy - 3, 3.5, 3.5, it, itD); cv.rect(hx + 1, hy - 9, 1, 3, PAL[20]); cv.rect(hx, hy - 8, 3, 1, PAL[20]); break;
    case 4: cv.rect(hx, hy - 30, 2, 40, itD); cv.ellipse(hx + 1, hy - 31, 3, 3, it); break;
    case 5: cv.rect(hx, hy - 16, 2, 22, PAL[3]); cv.trap(hx - 3, hy - 17, hy - 9, 4, 8, it, itD); break;
    case 6: cv.rect(hx - 3, hy - 4, 7, 9, it); cv.rect(hx - 2, hy - 3, 5, 7, PAL[7]); cv.rect(hx, hy - 3, 1, 7, itD); break;
    case 7: cv.rect(hx, hy - 30, 2, 38, PAL[3]); cv.rect(hx + 2, hy - 30, 12, 8, it); cv.rect(hx + 2, hy - 26, 12, 2, itD); break;
  }

  // Contorno oscuro alrededor del personaje.
  cv.charMode = false;
  const out: number[] = [];
  for (let i = 0; i < S * S; i++) {
    if (cv.char[i]) continue;
    const x = i % S, y = Math.floor(i / S);
    if ((x > 0 && cv.char[i - 1]) || (x < S - 1 && cv.char[i + 1]) || (y > 0 && cv.char[i - S]) || (y < S - 1 && cv.char[i + S])) out.push(i);
  }
  for (const i of out) cv.px[i] = OUTLINE;

  // Retoque píxel a píxel.
  for (let i = 0; i < S * S; i++) {
    const ch = a.retouch[i];
    if (!ch || ch === '.') continue;
    if (ch === 'x') cv.px[i] = null;
    else cv.px[i] = PAL[parseInt(ch, 32)] ?? cv.px[i];
  }
  return cv;
}

/** Anima un canvas: respira en reposo y saluda de vez en cuando. Devuelve la función para pararlo. */
export function animateAvatar(target: HTMLCanvasElement, getData: () => AvatarData, scale = 2): () => void {
  let t = 0;
  let stopped = false;
  const seq: AvatarFrame[] = ['idle0', 'idle0', 'idle1', 'idle1', 'idle0', 'idle0', 'idle1', 'idle1', 'idle0', 'idle0', 'idle1', 'idle1', 'wave0', 'wave1', 'wave2', 'wave1', 'wave2', 'wave1', 'wave0'];
  const offset = Math.floor(Math.random() * 12);
  // El canvas puede crearse antes de meterlo en la página: se para solo cuando
  // ya estuvo en ella y lo han quitado.
  let wasConnected = false;
  const tick = () => {
    if (stopped) return;
    if (target.isConnected) wasConnected = true;
    else if (wasConnected) return;
    drawAvatar(target, getData(), seq[(t + offset) % seq.length], scale);
    t++;
    window.setTimeout(tick, seq[(t + offset) % seq.length].startsWith('wave') ? 160 : 420);
  };
  tick();
  return () => (stopped = true);
}
