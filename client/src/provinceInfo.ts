import {
  GOODS,
  WEATHERS,
  BUILDING_COST,
  BUILDING_DESC,
  BUILDING_ICONS,
  BUILDING_NAMES,
  BUILDINGS,
  CULTURES,
  happinessTarget,
  populationCapacity,
  populationGrowth,
  provinceIncome,
  ROAD_BUILD_COST,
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

const isCoastal = (world: WorldModel, pid: number) => [...world.zones.values()].some((z) => z.coast.includes(pid));

export function cultureName(id: string) {
  return CULTURES.find((c) => c.id === id)?.name ?? id;
}
export function religionName(id: string) {
  return RELIGIONS.find((c) => c.id === id)?.name ?? id;
}

/** "unas 80.000 almas" */
function souls(n: number): string {
  if (n < 1000) return `apenas ${fmt.format(Math.round(n / 50) * 50)} almas`;
  if (n < 20000) return `unas ${fmt.format(Math.round(n / 500) * 500)} almas`;
  return `unas ${fmt.format(Math.round(n / 5000) * 5000)} almas`;
}

function mood(h: number): string {
  return h >= 75 ? 'leal y contenta con la Corona' : h >= 55 ? 'tranquila' : h >= 35 ? 'descontenta; se murmura en las tabernas' : h >= 20 ? 'al borde del motín' : 'en abierta rebeldía';
}

/**
 * Ficha de una provincia: unas líneas narradas, solo tres cifras a la vista
 * (oro, reclutas y contento), los edificios con lo que hacen y, plegados, los
 * números de detalle. Si `own`, botones para construir con un clic.
 */
export function provinceInfoHtml(world: WorldModel, p: Province, own = false, started = true): string {
  const area = world.areas.get(p.id);
  const country = world.countryOfProvince(p);
  const { target, factors } = happinessTarget(p, country);
  const income = provinceIncome(p, area, country);
  const growth = populationGrowth(p, area);
  const risk = revoltRisk(p);
  const capital = country?.capital === p.id;
  const bar = (v: number) => `<span class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%;background:${v < 20 ? '#b3402e' : v < 50 ? '#c9921e' : '#5d8a3a'}"></i></span>`;
  const tier = SETTLEMENT_NAMES[settlementTier(p.population)];
  const built = BUILDINGS.filter((b) => p.buildings[b]);
  const missing = BUILDINGS.filter((b) => !p.buildings[b] && (b !== 'port' || isCoastal(world, p.id)));
  const treasury = country?.treasury ?? 0;
  const story = `${tier} de ${esc(p.city)}${capital ? ', capital del reino' : ''}, con ${souls(p.population)} de cultura ${cultureName(p.culture).toLowerCase()} y fe ${religionName(p.religion).toLowerCase()}. Su gente está ${mood(p.happiness)}${growth > 0 ? ' y el lugar crece' : growth < 0 ? ' y se va despoblando' : ''}.`;
  return `
    <div class="pinfo">
      <div class="pinfo-head"><strong>${esc(p.name)}</strong>${capital ? ' <span class="tag">Capital</span>' : ''}</div>
      <div class="pinfo-sub">${country ? esc(country.name) : 'Tierra libre'}${(() => {
        const g = world.goods.get(p.id);
        const wx = WEATHERS[world.weatherOf(country?.id)];
        return `${g ? ` · produce ${GOODS[g].icon} ${GOODS[g].name.toLowerCase()}` : ''}${country && world.weatherOf(country.id) !== 'normal' ? ` · ${wx.icon} ${wx.name.toLowerCase()}` : ''}`;
      })()}</div>
      <p class="pinfo-story">${story}</p>
      <div class="pinfo-nums">
        <span title="Oro que rinde al año">💰 <b>${Math.round(income)}</b> oro</span>
        <span title="Hombres que puede dar cada año">⚔ <b>${fmt.format(recruitLimit(p, country))}</b> reclutas</span>
        <span title="Contento de la gente">${bar(p.happiness)} <b>${p.happiness} %</b></span>
      </div>
      ${risk.revolt > 0 ? `<p class="warn">Peligro de revuelta${risk.independence > 0 ? ' e incluso de independencia' : ''}.</p>` : ''}
      <div class="hud-label">Edificios</div>
      <ul class="bld-list">${built.map((b) => `<li><span class="bld-ic">${BUILDING_ICONS[b]}</span><b>${BUILDING_NAMES[b]}</b><small>${BUILDING_DESC[b]}</small></li>`).join('') || '<li class="hint">Ninguno todavía.</li>'}</ul>
      ${own && missing.length ? `<details class="bld-build" ${built.length ? '' : 'open'}><summary>🔨 Construir</summary>
        <ul class="bld-list">${missing.map((b) => `<li><span class="bld-ic">${BUILDING_ICONS[b]}</span><b>${BUILDING_NAMES[b]}</b><small>${BUILDING_DESC[b]}</small>
          <button data-build="${b}" ${treasury < BUILDING_COST[b] || !started ? 'disabled' : ''} title="${!started ? 'Se construye cuando empiece la partida' : treasury < BUILDING_COST[b] ? 'No tienes oro suficiente' : ''}">${BUILDING_COST[b]} oro</button></li>`).join('')}</ul>
      </details>` : ''}
      ${own && started ? (() => {
        const g = world.graph;
        const opts = [...(g.adj.get(p.id)?.keys() ?? [])].filter((q) => !g.road.get(p.id)?.has(q));
        const roads = [...(g.road.get(p.id) ?? [])].map((q) => world.provinces.get(q)?.name).filter(Boolean);
        return `<details class="bld-build"><summary>🛣 Caminos</summary>
          <p class="hint">${roads.length ? `Camino hacia ${roads.map((n) => esc(n!)).join(', ')}.` : 'Ningún camino sale de aquí.'} Por camino los ejércitos marchan el doble de rápido y las caravanas comercian.</p>
          ${opts.length ? `<div class="row"><select class="road-to">${opts.map((q) => `<option value="${q}">${esc(world.provinces.get(q)?.name ?? '?')}</option>`).join('')}</select><button class="road-build" ${treasury < ROAD_BUILD_COST ? 'disabled' : ''}>Construir (${ROAD_BUILD_COST} oro)</button></div>` : ''}
        </details>`;
      })() : ''}
      <details><summary>Ver detalles</summary>
        <dl>
          <dt>Población</dt><dd>${fmt.format(p.population)} <small>(máx. ${fmt.format(populationCapacity(p, area))}, ${growth >= 0 ? '+' : ''}${fmt.format(growth)}/año)</small></dd>
          <dt>Contento</dt><dd>${p.happiness} % <small>→ tiende a ${target} %</small></dd>
          <dt>Desarrollo</dt><dd>${p.development} / 10</dd>
          <dt>Casillas</dt><dd>${area?.cells ?? 0}</dd>
        </dl>
        <div class="hud-label">Por qué tiene este contento</div>
        <ul class="factors">${factors.map((f) => `<li><span>${esc(f.label)}</span><b>${f.value > 0 && f.label !== 'Base' ? '+' : ''}${f.value}</b></li>`).join('')}</ul>
        ${risk.revolt > 0 ? `<p class="warn">Riesgo de revuelta: ${Math.round(risk.revolt * 100)} % al año${risk.independence > 0 ? ` · de independencia: ${Math.round(risk.independence * 100)} %` : ''}</p>` : ''}
      </details>
    </div>`;
}
