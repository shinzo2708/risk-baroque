import type { Article } from '@risk/shared';

type Scene = NonNullable<Article['scene']>;

/**
 * Escena de batalla naval en pixel art: dos flotas frente a frente, fogonazos,
 * balas de cañón, humo y salpicaduras; al final los barcos del perdedor se
 * hunden. Se dibuja a 320×160 y se escala a píxeles enteros.
 */
export function openNavalScene(scene: Scene, title: string) {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box naval-scene" role="dialog" aria-label="Batalla naval">
      <div class="re-head"><div class="hud-title"></div><button class="close" aria-label="Cerrar">✕</button></div>
      <canvas width="320" height="160"></canvas>
      <div class="row"><span class="ns-a"></span><button class="replay">Repetir</button><span class="ns-b"></span></div>
    </div>`;
  document.body.append(overlay);
  overlay.querySelector('.hud-title')!.textContent = title.toUpperCase();
  overlay.querySelector('.ns-a')!.textContent = `${scene.nameA}${scene.winner === 'a' ? ' (vence)' : ''}`;
  overlay.querySelector('.ns-b')!.textContent = `${scene.nameB}${scene.winner === 'b' ? ' (vence)' : ''}`;
  const canvas = overlay.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;
  let raf = 0;
  let t0 = performance.now();
  const close = () => {
    cancelAnimationFrame(raf);
    overlay.remove();
  };
  overlay.querySelector('.close')!.addEventListener('click', close);
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  overlay.querySelector('.replay')!.addEventListener('click', () => (t0 = performance.now()));

  // Barcos de cada bando (como mucho 5 por bando, en proporción a su flota).
  const icons = (s: Scene['a']) => {
    const out: ('galleon' | 'galley' | 'transport')[] = [];
    const total = s.galleon + s.galley + s.transport || 1;
    for (const k of ['galleon', 'galley', 'transport'] as const) {
      const n = Math.round((s[k] / total) * Math.min(5, total));
      for (let i = 0; i < n; i++) out.push(k);
    }
    return out.length ? out.slice(0, 5) : ['galleon' as const];
  };
  const left = icons(scene.a), right = icons(scene.b);
  const seed = (n: number) => {
    const x = Math.sin(n * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  const px = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  };

  const ship = (x: number, y: number, kind: 'galleon' | 'galley' | 'transport', dir: 1 | -1, color: string, sink: number) => {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y + sink * 18));
    ctx.rotate(sink * 0.5 * dir);
    const w = kind === 'galleon' ? 30 : kind === 'galley' ? 26 : 22;
    // Casco.
    px(-w / 2, 0, w, 5, '#4a3a2a');
    px(-w / 2 + 2, 5, w - 4, 2, '#2a1f16');
    px(-w / 2 + 1, 1, w - 2, 2, '#8a6440');
    if (kind === 'galleon') px(dir > 0 ? -w / 2 : w / 2 - 6, -4, 6, 4, '#4a3a2a'); // castillo de popa
    // Mástiles y velas.
    const masts = kind === 'galleon' ? [-7, 3] : [0];
    for (const m of masts) {
      px(m, -18, 1, 18, '#2a1f16');
      px(m - 5, -16, 10, 9, '#efe4c8');
      px(m - 5, -16, 10, 2, color);
    }
    if (kind === 'galley') for (let k = -10; k <= 8; k += 4) px(k, 6, 1, 4, '#4a3a2a'); // remos
    px(masts[0], -21, dir * 5, 3, color); // gallardete
    ctx.restore();
  };

  const draw = (now: number) => {
    const t = (now - t0) / 1000;
    // Cielo y mar por franjas.
    const sky = ['#9dbcc4', '#adc8ce', '#bfd3d6'];
    sky.forEach((c, i) => px(0, i * 30, 320, 30, c));
    px(0, 90, 320, 70, '#5d86a0');
    for (let k = 0; k < 40; k++) {
      const wx = (seed(k) * 340 + t * (8 + seed(k + 9) * 6)) % 340 - 10;
      const wy = 96 + seed(k + 3) * 60;
      px(wx, wy, 6, 1, 'rgba(230,240,245,0.6)');
    }
    const sinkL = scene.winner === 'b' ? Math.max(0, Math.min(1, (t - 5) / 2.5)) : 0;
    const sinkR = scene.winner === 'a' ? Math.max(0, Math.min(1, (t - 5) / 2.5)) : 0;
    const bob = (i: number) => Math.sin(t * 2 + i) * 1.5;
    left.forEach((k, i) => ship(40 + (i % 3) * 24, 100 + Math.floor(i / 3) * 22 + bob(i), k, 1, scene.colorA, sinkL * (i % 2 ? 1 : 0.6)));
    right.forEach((k, i) => ship(280 - (i % 3) * 24, 100 + Math.floor(i / 3) * 22 + bob(i + 3), k, -1, scene.colorB, sinkR * (i % 2 ? 1 : 0.6)));
    // Cañonazos durante los primeros 6 s: fogonazo, bala en arco, salpicadura y humo.
    if (t < 7) {
      for (let k = 0; k < 10; k++) {
        const period = 1.4 + seed(k) * 0.8;
        const phase = (t + seed(k + 20) * period) % period;
        const fromLeft = k % 2 === 0;
        const sx = fromLeft ? 55 + seed(k + 1) * 50 : 265 - seed(k + 1) * 50;
        const ex = fromLeft ? 230 + seed(k + 2) * 60 : 30 + seed(k + 2) * 60;
        const sy = 98 + seed(k + 4) * 14;
        if (phase < 0.15) px(sx + (fromLeft ? 14 : -18), sy - 2, 4, 3, '#ffd27a');
        if (phase < 0.9) {
          const p = phase / 0.9;
          const bx = sx + (ex - sx) * p;
          const by = sy - Math.sin(p * Math.PI) * 30;
          px(bx, by, 2, 2, '#1f1b24');
        } else if (phase < 1.2) {
          const h = (phase - 0.9) * 30;
          px(ex - 1, 104 - h, 3, h, '#e8f0f4');
        }
        // Humo que sube desde el cañón.
        const sm = (phase + 0.3) % period;
        for (let q = 0; q < 3; q++) {
          const r = 2 + sm * 3 + q;
          ctx.fillStyle = `rgba(220,220,214,${Math.max(0, 0.5 - sm * 0.25)})`;
          ctx.beginPath();
          ctx.arc(sx + (fromLeft ? 16 : -16) + q * 3, sy - 6 - sm * 10 - q * 4, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
}
