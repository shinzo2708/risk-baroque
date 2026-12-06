// Cinemáticas: la transición de año nuevo (telón, pergamino y campanas) y las
// decisiones del año como un pergamino que se despliega en el centro.
import { eventFx, fxChips } from './consequences';
import { EVENTS, type GameEvent, type TurnSummary } from '@risk/shared';
import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { music } from './music';

/** Campanadas con Web Audio (solo si la música está encendida). */
function bells(times: number) {
  if (!music.isEnabled()) return;
  try {
    const ctx = new AudioContext();
    for (let k = 0; k < times; k++) {
      const t = ctx.currentTime + 0.15 + k * 0.9;
      for (const [f, v] of [[392, 0.25], [784, 0.12], [1176, 0.06], [523, 0.08]] as const) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = f * (k % 2 ? 0.89 : 1);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(v, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(t);
        o.stop(t + 2.5);
      }
    }
    window.setTimeout(() => void ctx.close(), times * 900 + 3000);
  } catch {
    /* sin audio */
  }
}

/**
 * Transición de año nuevo: se abre un telón granate, baja un pergamino con
 * "Año de Gracia N" y suenan campanas. Dura unos 4,5 s; un clic la salta.
 */
export function yearCinematic(year: number, s: TurnSummary | null): Promise<void> {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'cine';
    const battles = (s?.battles.length ?? 0) + (s?.naval?.length ?? 0);
    const conquests = s?.conquests.filter((c) => c.to > 0).length ?? 0;
    el.innerHTML = `
      <canvas class="cine-curtain" width="320" height="180"></canvas>
      <div class="cine-scroll">
        <div class="cine-small">Termina el año ${year - 1}</div>
        <div class="cine-year">Año de Gracia ${year}</div>
        <div class="cine-small">${battles ? `${battles} ${battles === 1 ? 'batalla' : 'batallas'}` : 'Un año sin batallas'}${conquests ? ` · ${conquests} ${conquests === 1 ? 'provincia cambia' : 'provincias cambian'} de manos` : ''}</div>
        <div class="cine-hint">Clic para continuar</div>
      </div>`;
    document.body.append(el);
    bells(3);
    const cv = el.querySelector<HTMLCanvasElement>('canvas')!;
    const ctx = cv.getContext('2d')!;
    const t0 = performance.now();
    let raf = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      el.classList.add('out');
      window.setTimeout(() => {
        el.remove();
        resolve();
      }, 500);
    };
    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      // Telón: dos cortinas que se abren con pliegues de píxel.
      const open = Math.min(1, Math.max(0, (t - 0.3) / 1.4));
      ctx.clearRect(0, 0, 320, 180);
      ctx.fillStyle = 'rgba(20,12,8,0.85)';
      ctx.fillRect(0, 0, 320, 180);
      const w = 160 * (1 - open * 0.85);
      for (const side of [0, 1]) {
        for (let x = 0; x < w; x += 4) {
          const shade = (Math.floor(x / 4) % 3) * 18;
          ctx.fillStyle = `rgb(${110 + shade},${22 + shade / 3},${32 + shade / 3})`;
          const px = side ? 320 - x - 4 : x;
          ctx.fillRect(px, 0, 4, 180);
        }
        ctx.fillStyle = '#e0b040';
        ctx.fillRect(side ? 320 - w : w - 2, 0, 2, 180);
      }
      // Cenefa dorada arriba.
      ctx.fillStyle = '#7a1f2b';
      ctx.fillRect(0, 0, 320, 14);
      ctx.fillStyle = '#e0b040';
      for (let x = 0; x < 320; x += 10) ctx.fillRect(x + 2, 10, 6, 4);
      if (t > 4.6) finish();
      else raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    el.addEventListener('click', finish);
  });
}

/** Icono de pixel art para cada suceso (dibujado con rectángulos). */
function drawIllustration(cv: HTMLCanvasElement, defId: string) {
  const ctx = cv.getContext('2d')!;
  const P = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x * 4, y * 4, w * 4, h * 4);
  };
  ctx.clearRect(0, 0, cv.width, cv.height);
  P(0, 0, 32, 20, '#d9c89c');
  const kind =
    ['cosecha', 'sequia', 'feria'].includes(defId) ? 'campo'
    : ['peste', 'invierno'].includes(defId) ? 'calavera'
    : ['bandidos', 'motin', 'nobles', 'concilio'].includes(defId) ? 'espadas'
    : ['mercaderes', 'plata', 'moneda'].includes(defId) ? 'monedas'
    : ['catedral', 'hereje', 'paz_dios', 'cruzada', 'misioneros'].includes(defId) ? 'iglesia'
    : ['murallas'].includes(defId) ? 'torre'
    : ['cometa'].includes(defId) ? 'cometa'
    : 'corona';
  switch (kind) {
    case 'campo':
      P(0, 12, 32, 8, '#8a9a4a');
      for (let x = 2; x < 32; x += 4) { P(x, 6, 1, 7, '#c9a24a'); P(x - 1, 5, 3, 2, '#e0b040'); }
      P(24, 2, 4, 4, '#f2c14e');
      break;
    case 'calavera':
      P(10, 3, 12, 10, '#efe4c8'); P(12, 13, 8, 3, '#efe4c8');
      P(12, 6, 3, 3, '#1f1b24'); P(17, 6, 3, 3, '#1f1b24'); P(15, 10, 2, 2, '#1f1b24');
      for (let x = 13; x < 20; x += 2) P(x, 14, 1, 2, '#1f1b24');
      break;
    case 'espadas':
      for (let k = 0; k < 12; k++) { P(8 + k, 3 + k, 2, 2, '#c8ccd0'); P(22 - k, 3 + k, 2, 2, '#c8ccd0'); }
      P(18, 14, 6, 2, '#8a6440'); P(8, 14, 6, 2, '#8a6440');
      break;
    case 'monedas':
      for (const [x, y] of [[8, 10], [14, 8], [20, 11], [11, 4], [18, 3]]) { P(x, y, 5, 5, '#e0b040'); P(x + 1, y + 1, 3, 3, '#f2c14e'); }
      break;
    case 'iglesia':
      P(10, 8, 12, 10, '#efe4c8'); P(13, 2, 6, 6, '#efe4c8'); P(15, 0, 2, 3, '#7a5a3a'); P(14, 1, 4, 1, '#7a5a3a');
      P(14, 12, 4, 6, '#4a3a2a'); P(11, 9, 2, 2, '#5fa8d3'); P(19, 9, 2, 2, '#5fa8d3');
      break;
    case 'torre':
      P(11, 4, 10, 14, '#9e9e9e'); for (let x = 11; x < 21; x += 3) P(x, 2, 2, 2, '#9e9e9e');
      P(14, 12, 4, 6, '#4a3a2a'); P(13, 7, 2, 2, '#1f1b24');
      break;
    case 'cometa':
      P(0, 0, 32, 20, '#2b2b3b');
      for (let k = 0; k < 14; k++) P(6 + k, 14 - k / 2, 2, 1, k > 10 ? '#fff1a8' : '#b39ddb');
      P(20, 6, 3, 3, '#fff1a8');
      for (const [x, y] of [[3, 3], [27, 4], [12, 2], [29, 15]]) P(x, y, 1, 1, '#ffffff');
      break;
    default:
      P(9, 8, 14, 8, '#e0b040'); for (const x of [9, 15, 21]) P(x, 4, 2, 4, '#e0b040');
      P(15, 10, 2, 2, '#c8102e');
  }
}

/**
 * Las decisiones pendientes del rey, una tras otra, como un pergamino que se
 * despliega en el centro con su ilustración y botones grandes. "Más tarde"
 * cierra sin decidir (se puede abrir luego desde Administración).
 */
export async function decisionsCinematic(socket: GameSocket, world: WorldModel, countryId: number) {
  const pending = () =>
    world.events.filter((e) => {
      const def = EVENTS.find((d) => d.id === e.def);
      return def && ((def.scope === 'country' && e.countryId === countryId && !e.choice) || (def.scope === 'vote' && !e.votes[countryId]));
    }).sort((x, y) => Number(!!y.major) - Number(!!x.major));
  const fill = (text: string, e: GameEvent) => {
    const c = e.countryId !== null ? world.countries.get(e.countryId) : undefined;
    const p = e.province !== null ? world.provinces.get(e.province)?.name ?? 'la provincia' : 'la provincia';
    return text
      .replaceAll('{reino}', c?.name ?? 'el reino')
      .replaceAll('{rey}', c?.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'el gobierno')
      .replaceAll('{provincia}', p);
  };
  for (const e of pending()) {
    const def = EVENTS.find((d) => d.id === e.def)!;
    const stop = await new Promise<boolean>((resolve) => {
      const el = document.createElement('div');
      el.className = 'cine decision';
      el.innerHTML = `
        <div class="cine-parchment">
          <div class="cine-small">${def.scope === 'vote' ? 'Los reyes votan' : e.major ? '⚜ El gran asunto del año ⚜' : 'Un asunto menor para su majestad'}</div>
          <canvas class="cine-art" width="128" height="80"></canvas>
          <h2></h2>
          <p class="cine-text"></p>
          <div class="cine-options"></div>
          <button class="cine-later">Decidir más tarde</button>
        </div>`;
      document.body.append(el);
      drawIllustration(el.querySelector('canvas')!, def.id);
      el.querySelector('h2')!.textContent = fill(def.title, e);
      // El texto aparece letra a letra, como si se leyera en voz alta.
      const full = fill(def.text, e) + (e.note ? ` ${e.note}` : '');
      const tp = el.querySelector<HTMLElement>('.cine-text')!;
      let i = 0;
      const typer = window.setInterval(() => {
        i += 2;
        tp.textContent = full.slice(0, i);
        if (i >= full.length) window.clearInterval(typer);
      }, 22);
      const box = el.querySelector<HTMLElement>('.cine-options')!;
      for (const o of def.options) {
        const b = document.createElement('button');
        b.className = 'cine-option';
        const t = document.createElement('b');
        t.textContent = e.labels?.[o.id] ?? o.label;
        // Antes de elegir: cuánto cuesta, qué pasa y a quién gusta.
        const sm = document.createElement('span');
        sm.innerHTML = fxChips(eventFx(def.id, o.id, o.effect));
        b.append(t, sm);
        b.addEventListener('click', async () => {
          try {
            await request(socket, 'events:choose', { uid: e.uid, option: o.id });
          } catch {
            /* si falla, se puede repetir desde Administración */
          }
          window.clearInterval(typer);
          el.classList.add('out');
          window.setTimeout(() => {
            el.remove();
            resolve(false);
          }, 400);
        });
        box.append(b);
      }
      el.querySelector('.cine-later')!.addEventListener('click', () => {
        window.clearInterval(typer);
        el.remove();
        resolve(true);
      });
    });
    if (stop) break;
  }
}
