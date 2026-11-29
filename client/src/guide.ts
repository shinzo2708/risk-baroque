import type { WorldModel } from './world';
import { animateAvatar } from './avatar';

const KEY = 'rb-guide-done';

export function guideDone(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}

/**
 * El canciller recibe al rey nuevo y le explica el juego en cuatro pasos,
 * como escena de rol. Se salta con un clic y se repite desde "❓ Guía".
 */
export function openGuide(world: WorldModel, countryId: number): Promise<void> {
  const c = world.countries.get(countryId);
  if (!c) return Promise.resolve();
  const chancellor = c.court?.council.find((x) => x.role === 'chancellor');
  const who = chancellor?.name ?? 'Vuestro canciller';
  const king = 'Majestad';
  const steps = [
    `${king}, bienvenido a vuestro trono. Soy ${who}, canciller de ${c.name}. Permitidme explicaros cómo se gobierna este reino; no os robaré más de cuatro minutos… o eso espero.`,
    `Cada año, lo primero es decidir qué hará la Corona. Pulsad <b>✍ Acción del turno</b> y escribidlo con vuestras palabras: una reforma, una boda, subir impuestos, contratar mercenarios, una intriga… El Máster lo leerá y os contará qué ocurrió.`,
    `No gobernáis solo. En el panel de la izquierda está <b>vuestro consejo</b>: haced clic en cualquiera de nosotros para pedir consejo sobre el oro, los ejércitos, los vecinos o la fe. Y en <b>📜 Mi reino</b> tenéis la ficha de la nación, su historia y las cartas del espía.`,
    `Al acabar el año llega <b>📰 la Gaceta</b> con lo que ha pasado en todos los reinos, y después vuestro despacho. Cuando hayáis dado vuestras órdenes, pulsad <b>Pasar el año ⏳</b>. Si os perdéis, el botón <b>❓ Guía</b> junto al año me hará volver. ¡Larga vida al rey!`,
  ];
  return new Promise((resolve) => {
    let i = 0;
    const overlay = document.createElement('div');
    overlay.className = 'modal';
    overlay.innerHTML = `<div class="modal-box guide" role="dialog" aria-label="Guía del canciller">
      <div class="re-head"><div class="hud-title">AUDIENCIA CON EL CANCILLER</div><button class="close" aria-label="Saltar la guía">✕</button></div>
      <div class="guide-scene"><canvas></canvas><div><div class="guide-who"></div><div class="guide-text"></div></div></div>
      <div class="guide-dots">${steps.map(() => '<i></i>').join('')}</div>
      <div class="le-actions"><button class="g-skip">Saltar</button><button class="g-back">← Atrás</button><button class="g-next on">Siguiente →</button></div>
    </div>`;
    document.body.append(overlay);
    const cv = overlay.querySelector('canvas')!;
    const stop = chancellor ? animateAvatar(cv, () => chancellor.avatar, 3) : () => {};
    overlay.querySelector('.guide-who')!.textContent = who;
    const text = overlay.querySelector<HTMLElement>('.guide-text')!;
    const close = () => {
      stop();
      overlay.remove();
      try {
        localStorage.setItem(KEY, '1');
      } catch {
        /* */
      }
      resolve();
    };
    const show = () => {
      text.innerHTML = steps[i];
      overlay.querySelectorAll('.guide-dots i').forEach((d, j) => d.classList.toggle('on', j === i));
      overlay.querySelector<HTMLButtonElement>('.g-back')!.disabled = i === 0;
      overlay.querySelector('.g-next')!.textContent = i === steps.length - 1 ? 'Entendido' : 'Siguiente →';
    };
    overlay.querySelector('.close')!.addEventListener('click', close);
    overlay.querySelector('.g-skip')!.addEventListener('click', close);
    overlay.querySelector('.g-back')!.addEventListener('click', () => {
      i = Math.max(0, i - 1);
      show();
    });
    overlay.querySelector('.g-next')!.addEventListener('click', () => {
      if (i === steps.length - 1) return close();
      i++;
      show();
    });
    show();
  });
}
