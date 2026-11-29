import type { WorldModel } from './world';
import { request, type GameSocket } from './net';
import { gazetteReadYear, openGazette } from './gazette';
import { decisionsCinematic, yearCinematic } from './cinematics';
import { dispatchReadYear, openDispatch } from './dispatch';
import { guideDone, openGuide } from './guide';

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

  // Al entrar: la Gaceta sin leer y después las decisiones pendientes.
  let checked = false;
  world.on((e) => {
    if (e.type !== 'snapshot' || checked) return;
    // La primera vez que entra un rey, el canciller le recibe y le explica el juego.
    const me = myCountry();
    if (!world.meta.started) {
      if (me !== null && !guideDone()) {
        checked = true;
        void run(() => openGuide(world, me));
      }
      return;
    }
    checked = true;
    void run(async () => {
      if (me !== null && !guideDone()) await openGuide(world, me);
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
