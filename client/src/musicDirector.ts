import { EVENTS } from '@risk/shared';
import type { WorldModel } from './world';
import { music, type Mood } from './music';

/**
 * Elige la música según lo que pasa en la partida:
 * guerra si este año hubo batallas tuyas, asedio si tu reino está muy
 * descontento o ha perdido la capital, invierno con el Gran Invierno, la
 * peste o la sequía, luto si muere tu rey, y paz el resto del tiempo.
 */
export function mountMusicDirector(world: WorldModel, myCountry: () => number | null) {
  let battleYear = -1;
  let lastRuler: string | null = null;

  const pickBase = (): Mood => {
    const cid = myCountry();
    const c = cid !== null ? world.countries.get(cid) : undefined;
    if (!world.meta.started || !c) return 'corte';
    if (battleYear === world.turn.year - 1) return 'guerra';
    const own = [...world.provinces.values()].filter((p) => p.countryId === c.id);
    const avg = own.length ? own.reduce((s, p) => s + p.happiness, 0) / own.length : 50;
    if (!c.capital || avg < 30) return 'asedio';
    const gloomy = world.events.some((e) => {
      const def = EVENTS.find((d) => d.id === e.def);
      return (e.countryId === null || e.countryId === c.id) && ['invierno', 'peste', 'sequia'].includes(def?.id ?? '');
    });
    if (gloomy) return 'invierno';
    // Con flota propia en el mar, suena la música marinera.
    if (world.fleets.some((f) => f.countryId === c.id)) return 'mar';
    return 'paz';
  };

  const update = () => music.setBase(pickBase());

  world.on((e) => {
    if (e.type === 'resolved') {
      const cid = myCountry();
      if (cid !== null && (e.summary.battles.some((b) => b.attacker === cid || b.defender === cid) || (e.summary.naval ?? []).some((b) => b.a === cid || b.b === cid))) battleYear = e.summary.year;
    }
    if (e.type === 'countries' || e.type === 'snapshot') {
      const cid = myCountry();
      const r = cid !== null ? world.countries.get(cid)?.ruler : undefined;
      const now = r ? `${r.name}·${r.title}` : null;
      // El rey ha cambiado tras pasar el año: ha muerto y le sucede otro.
      if (lastRuler && now && now !== lastRuler && world.meta.started) music.pushOverlay('luto', 90_000);
      lastRuler = now;
    }
    if (e.type !== 'cells') update();
  });
  update();
}
