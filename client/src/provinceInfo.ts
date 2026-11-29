import {
  BUILDING_NAMES,
  BUILDINGS,
  CULTURES,
  happinessTarget,
  populationCapacity,
  populationGrowth,
  provinceIncome,
  recruitLimit,
  RELIGIONS,
  revoltRisk,
  SETTLEMENT_NAMES,
  settlementTier,
  type Province,
} from '@risk/shared';
import type { WorldModel } from './world';
import { esc } from './net';

const fmt = new Intl.NumberFormat('es-ES');

export function cultureName(id: string) {
  return CULTURES.find((c) => c.id === id)?.name ?? id;
}
export function religionName(id: string) {
  return RELIGIONS.find((c) => c.id === id)?.name ?? id;
}

/** Ficha de solo lectura de una provincia, con lo que calculan las reglas. */
export function provinceInfoHtml(world: WorldModel, p: Province): string {
  const area = world.areas.get(p.id);
  const country = world.countryOfProvince(p);
  const { target, factors } = happinessTarget(p, country);
  const income = provinceIncome(p, area, country);
  const growth = populationGrowth(p, area);
  const risk = revoltRisk(p);
  const capital = country?.capital === p.id;
  const bar = (v: number) => `<span class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%;background:${v < 20 ? '#b3402e' : v < 50 ? '#c9921e' : '#5d8a3a'}"></i></span>`;
  return `
    <div class="pinfo">
      <div class="pinfo-head"><strong>${esc(p.name)}</strong>${capital ? ' <span class="tag">Capital</span>' : ''}</div>
      <div class="pinfo-sub">${country ? esc(country.name) : 'Tierra libre'} · ${SETTLEMENT_NAMES[settlementTier(p.population)]} de ${esc(p.city)} · ${area?.cells ?? 0} casillas</div>
      <dl>
        <dt>Población</dt><dd>${fmt.format(p.population)} <small>(máx. ${fmt.format(populationCapacity(p, area))}, ${growth >= 0 ? '+' : ''}${fmt.format(growth)}/turno)</small></dd>
        <dt>Contento</dt><dd>${bar(p.happiness)} ${p.happiness} % <small>→ tiende a ${target} %</small></dd>
        <dt>Desarrollo</dt><dd>${p.development} / 10</dd>
        <dt>Oro por turno</dt><dd>${income}</dd>
        <dt>Reclutas</dt><dd>${fmt.format(recruitLimit(p))} por turno</dd>
        <dt>Cultura</dt><dd>${cultureName(p.culture)}</dd>
        <dt>Religión</dt><dd>${religionName(p.religion)}</dd>
        <dt>Edificios</dt><dd>${BUILDINGS.filter((b) => p.buildings[b]).map((b) => `${BUILDING_NAMES[b]} ${p.buildings[b]}`).join(', ') || 'Ninguno'}</dd>
      </dl>
      <details><summary>Por qué tiene este contento</summary>
        <ul class="factors">${factors.map((f) => `<li><span>${esc(f.label)}</span><b>${f.value > 0 && f.label !== 'Base' ? '+' : ''}${f.value}</b></li>`).join('')}</ul>
      </details>
      ${risk.revolt > 0 ? `<p class="warn">Riesgo de revuelta: ${Math.round(risk.revolt * 100)} % por turno${risk.independence > 0 ? ` · de independencia: ${Math.round(risk.independence * 100)} %` : ''}</p>` : ''}
    </div>`;
}
