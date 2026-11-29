import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { gazetteReadYear, openGazette } from './gazette';
import { decisionsCinematic, yearCinematic } from './cinematics';
import { dispatchReadYear, openDispatch } from './dispatch';
import { guideDone, openGuide } from './guide';
import { needsFounding, openFounding } from './founding';
import { pendingOf } from './pending';
import { openTurnAction } from './turnAction';

/** Recordatorio amable: tarjeta con el siguiente paso del año. */
function nudgeAction(socket: GameSocket, world: WorldModel): Promise<void> {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'modal';
    el.innerHTML = `<div class="modal-box nudge" role="dialog" aria-label="Tu acción del año">
      <div class="nudge-ic">✍</div>
      <div class="hud-title">TU ACCIÓN DEL AÑO ${world.turn.year}</div>
      <p>¿Qué hará tu reino este año? Escríbelo con tus palabras: una reforma, una boda, una obra, una intriga, subir impuestos, contratar mercenarios… El Máster lo leerá y te contará qué pasó.</p>
      <div class="le-actions"><button class="n-later">Luego</button><button class="n-go on">Escribirla ahora</button></div>
    </div>`;
    document.body.append(el);
    const done = () => {
      el.remove();
      resolve();
    };
    el.querySelector('.n-later')!.addEventListener('click', done);
    el.querySelector('.n-go')!.addEventListener('click', () => {
      done();
      void openTurnAction(socket, world);
    });
  });
}

/**
 * Lo que pasa al cambiar de año, para cada jugador conectado:
 * cinemática de año nuevo → la Gaceta se abre sola → las decisiones del año
 * aparecen en el centro. Al entrar, si hay una Gaceta sin leer, se abre.
 */
export function mountTurnFlow(socket: GameSocket, world: WorldModel, myCountry: () => number | null) {
  let busy = false;
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  };
  const decisions = async () => {
    const cid = myCountry();
    if (cid !== null && world.meta.started) await decisionsCinematic(socket, world, cid);
    // Después de los sucesos, si aún no ha escrito su acción del año, se le recuerda.
    await new Promise((r) => setTimeout(r, 600));
    if (cid !== null && world.meta.started && pendingOf(world, cid).action) await nudgeAction(socket, world);
  };

  world.on((e) => {
    if (e.type !== 'resolved') return;
    void run(async () => {
      await yearCinematic(e.summary.year + 1, e.summary);
      // Espera un momento a que lleguen los sucesos del año nuevo.
      await new Promise((r) => setTimeout(r, 300));
      await openGazette(socket, e.summary.year);
      if (myCountry() !== null) await openDispatch(socket, e.summary.year);
      await decisions();
    });
  });

  // La primera vez que entra un rey: funda su reino (pre-tutorial) y después
  // el canciller le recibe y le explica el juego.
  const intro = async (me: number) => {
    if (needsFounding(world, me)) {
      await openFounding(socket, world, me);
      // Espera a que llegue el reino ya fundado (nombre nuevo) antes de la audiencia.
      await new Promise<void>((r) => {
        const t = setTimeout(r, 1500);
        const off = world.on((e) => {
          if (e.type !== 'countries') return;
          clearTimeout(t);
          off();
          r();
        });
      });
    }
    if (!guideDone()) await openGuide(world, me);
  };
  // Si le toca un reino estando ya dentro (sorteo), la fundación sale entonces.
  world.on((e) => {
    if (e.type !== 'countries' || !checked) return;
    const me = myCountry();
    if (me !== null && needsFounding(world, me)) void run(() => intro(me));
  });

  // Al entrar: la Gaceta sin leer y después las decisiones pendientes.
  let checked = false;
  world.on((e) => {
    if (e.type !== 'snapshot' || checked) return;
    const me = myCountry();
    if (!world.meta.started) {
      checked = true;
      if (me !== null && (needsFounding(world, me) || !guideDone())) void run(() => intro(me));
      return;
    }
    checked = true;
    void run(async () => {
      if (me !== null) await intro(me);
      try {
        const years = await request<number[]>(socket, 'gazette:years');
        if (years.length && years[0] > gazetteReadYear()) await openGazette(socket, years[0]);
        if (years.length && years[0] > dispatchReadYear() && myCountry() !== null) await openDispatch(socket, years[0]);
      } catch {
        /* sin Gaceta */
      }
      await decisions();
    });
  });
}
