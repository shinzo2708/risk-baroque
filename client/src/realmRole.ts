// El rol del rey: sus dioses (favor, patrón, rezar, ofrendas y sacrificios,
// sueños y pruebas, campeones), la fe (lugares santos, guerra santa,
// herejías y órdenes sagradas), la corte (festín, duelo, educar al heredero,
// buscar consorte) y los viajes en etapas, todo con escenas animadas en pixel
// art al estilo de los sucesos de Crusader Kings; y las apariciones divinas.
import {
  ACT_KINDS,
  COURT_ACTIONS,
  DOMAINS,
  EDUCATION_FOCUS,
  HOLY_WAR_PIETY,
  JOURNEYS,
  ORDER_COST,
  PERSECUTE_COST,
  QUEST_NAMES,
  RELATION_NAMES,
  TEMPERAMENTS,
  kingMood,
  type DivineAct,
  type DivineView,
  type JourneyKind,
  type JourneyStage,
} from '@risk/shared';
import { esc, request, type GameSocket } from './net';
import type { WorldModel } from './world';
import { ACT_SCENE, playScene, type SceneOpts } from './pixelScene';
import { animateAvatar } from './avatar';

const fmt = (n: number) => Math.round(n).toLocaleString('es-ES');

function sceneOpts(world: WorldModel, countryId: number, extra: Partial<SceneOpts> = {}): SceneOpts {
  return { colorA: world.countries.get(countryId)?.color, ...extra };
}

/**
 * Ventana de suceso al estilo CK3: ilustración animada, retrato del rey,
 * texto y opciones; al elegir, se cuenta lo que pasó (antes no se sabe).
 */
export function eventWindow(p: {
  world: WorldModel;
  countryId: number;
  title: string;
  scene: string;
  opts?: SceneOpts;
  text: string;
  options: { id: string; label: string }[];
  choose: (id: string) => Promise<{ outcome: string; effects?: string[]; next?: () => void } | null>;
  onClose?: () => void;
}): void {
  const overlay = document.createElement('div');
  overlay.className = 'modal ck-modal';
  overlay.innerHTML = `<div class="modal-box ck-event" role="dialog" aria-label="${esc(p.title)}">
    <div class="ck-title">${esc(p.title)}<button class="ck-later" title="Cerrar: se puede seguir más tarde" aria-label="Cerrar">✕</button></div>
    <div class="ck-art"><canvas class="ck-scene"></canvas><canvas class="ck-portrait" width="64" height="64" title="Vuestro rey"></canvas></div>
    <p class="ck-text"></p>
    <div class="ck-options"></div>
  </div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.ck-event')!;
  const stopScene = playScene(box.querySelector('.ck-scene')!, p.scene, p.opts ?? sceneOpts(p.world, p.countryId));
  const ruler = p.world.countries.get(p.countryId)?.ruler;
  const pc = box.querySelector<HTMLCanvasElement>('.ck-portrait')!;
  const stopAv = ruler ? animateAvatar(pc, () => p.world.countries.get(p.countryId)?.ruler?.avatar ?? ruler.avatar, 1) : () => {};
  if (ruler) pc.parentElement!.classList.add(`mood-${kingMood(ruler)}`);
  const close = () => {
    stopScene();
    stopAv();
    overlay.remove();
    p.onClose?.();
  };
  box.querySelector('.ck-later')!.addEventListener('click', close);
  box.querySelector('.ck-text')!.textContent = p.text;
  const opts = box.querySelector<HTMLElement>('.ck-options')!;
  for (const o of p.options) {
    const b = document.createElement('button');
    b.className = 'ck-opt';
    b.textContent = o.label;
    b.addEventListener('click', async () => {
      opts.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = true));
      try {
        const r = await p.choose(o.id);
        if (!r) return close();
        box.querySelector('.ck-text')!.innerHTML = `<i>«${esc(o.label)}»</i><br>${esc(r.outcome)}`;
        opts.innerHTML = r.effects?.length ? `<div class="ck-fx">${r.effects.map((e) => `<span>${esc(e)}</span>`).join('')}</div>` : '';
        const go = document.createElement('button');
        go.className = 'ck-opt on';
        go.textContent = r.next ? 'Seguir el camino →' : 'Continuar';
        go.addEventListener('click', () => {
          close();
          r.next?.();
        });
        opts.append(go);
      } catch (err) {
        opts.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = false));
        box.querySelector('.ck-text')!.textContent = `${p.text}\n\n⚠ ${(err as Error).message}`;
      }
    });
    opts.append(b);
  }
  if (!p.options.length) {
    const b = document.createElement('button');
    b.className = 'ck-opt on';
    b.textContent = 'Continuar';
    b.addEventListener('click', close);
    opts.append(b);
  }
}

/** Aparición de un dios a pantalla completa (acto aprobado por el Máster). */
/** Espera a que no haya otra ventana abierta (Gaceta, sucesos, guía…). */
async function waitQuiet() {
  for (let i = 0; i < 600; i++) {
    if (!document.querySelector('.modal:not(.vision-modal), .cine')) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export function showVision(socket: GameSocket, world: WorldModel, countryId: number, a: DivineAct, godInfo?: { name: string; epithet: string; color: string; icon: string; female: boolean }): Promise<void> {
  return waitQuiet().then(() => new Promise<void>((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal vision-modal';
    overlay.innerHTML = `<div class="vision">
      <canvas class="vision-art"></canvas>
      <div class="vision-text"><div class="vision-kind">${ACT_KINDS[a.kind].icon} ${esc(ACT_KINDS[a.kind].name)}</div><h2></h2><p></p>
      <button class="ck-opt on vision-ok">Que así sea</button></div></div>`;
    document.body.append(overlay);
    const god = godInfo ? { color: godInfo.color, icon: godInfo.icon, female: godInfo.female, name: godInfo.name } : undefined;
    const sceneKey = a.kind === 'sueno' || a.kind === 'senal' || a.kind === 'campeon' ? 'apparition' : ACT_SCENE[a.kind] ?? 'apparition';
    const stop = playScene(overlay.querySelector('.vision-art')!, sceneKey === 'apparition' ? 'apparition' : sceneKey, sceneOpts(world, countryId, { god }));
    overlay.querySelector('h2')!.textContent = a.title;
    overlay.querySelector('p')!.textContent = a.text;
    overlay.querySelector('.vision-ok')!.addEventListener('click', () => {
      stop();
      overlay.remove();
      void request(socket, 'divine:seen', { id: a.id }).catch(() => {});
      resolve();
    });
  }));
}

/** Al entrar y cuando el Máster aprueba un acto: el rey ve las apariciones pendientes. */
export function mountVisions(socket: GameSocket, world: WorldModel, myCountry: () => number | null) {
  let busy = false;
  const godInfo = async (id: string) => {
    try {
      const v = await request<DivineView>(socket, 'divine:get');
      const g = v.pantheon.find((x) => x.id === id);
      return g ? { name: g.name, epithet: g.epithet, color: DOMAINS[g.domain].color, icon: DOMAINS[g.domain].icon, female: g.female } : undefined;
    } catch {
      return undefined;
    }
  };
  const check = async () => {
    const me = myCountry();
    if (me === null || busy || !world.meta.started) return;
    busy = true;
    try {
      const v = await request<DivineView>(socket, 'divine:get');
      for (const a of v.visions) {
        const g = v.pantheon.find((x) => x.id === a.god);
        await showVision(socket, world, me, a, g ? { name: g.name, epithet: g.epithet, color: DOMAINS[g.domain].color, icon: DOMAINS[g.domain].icon, female: g.female } : undefined);
      }
    } catch {
      /* */
    }
    busy = false;
  };
  socket.on('divine:vision', async (a) => {
    const me = myCountry();
    if (me === null || a.country !== me || busy) return;
    busy = true;
    await showVision(socket, world, me, a, await godInfo(a.god));
    busy = false;
  });
  let done = false;
  world.on((e) => {
    if (e.type === 'snapshot' && !done) {
      done = true;
      setTimeout(() => void check(), 4000);
    }
  });
}

/** Un viaje en curso: muestra la etapa que toca y, al elegir, la siguiente. */
export function playJourneyStage(socket: GameSocket, world: WorldModel, countryId: number, stage: JourneyStage, onDone?: () => void) {
  eventWindow({
    world,
    countryId,
    title: stage.title,
    scene: stage.scene,
    text: stage.text,
    options: stage.options,
    choose: async (id) => {
      const r = await request<{ stage: JourneyStage; next: JourneyStage | null; done: boolean }>(socket, 'journey:choose', { option: id });
      return {
        outcome: r.stage.outcome ?? '',
        effects: r.stage.effects,
        next: r.next ? () => playJourneyStage(socket, world, countryId, r.next!, onDone) : onDone,
      };
    },
  });
}

/** La ventana del rol del rey: Dioses, Fe, Corte y Viajes. */
export async function openRealmRole(socket: GameSocket, world: WorldModel, countryId: number, startTab = 'dioses') {
  const overlay = document.createElement('div');
  overlay.className = 'modal';
  overlay.innerHTML = `<div class="modal-box realm-role" role="dialog" aria-label="Dioses, fe, corte y viajes"><p class="hint">Cargando…</p></div>`;
  document.body.append(overlay);
  const box = overlay.querySelector<HTMLElement>('.realm-role')!;
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  let tab = startTab;
  let msg = '';
  const cname = (id: number | null) => (id !== null ? world.countries.get(id)?.name ?? '?' : 'tierra libre');
  const pname = (id: number) => world.provinces.get(id)?.name ?? '?';

  const render = async () => {
    let v: DivineView;
    try {
      v = await request<DivineView>(socket, 'divine:get');
    } catch (err) {
      box.innerHTML = `<p class="hint">${esc((err as Error).message)}</p><button class="close">Cerrar</button>`;
      box.querySelector('.close')!.addEventListener('click', close);
      return;
    }
    const c = world.countries.get(countryId);
    const r = c?.ruler;
    const mood = r ? kingMood(r) : 'normal';
    const moodText = { feliz: '😊 Contento', normal: '🙂 Sereno', estresado: '😣 Estresado', enfermo: '🤒 Enfermo', herido: '🩹 Herido', viajando: '🐎 De viaje' }[mood];
    const tabs = [['dioses', '✨ Dioses'], ['fe', '⛪ Fe'], ['corte', '👑 Corte'], ['viajes', '🗺 Viajes']];
    let body = '';
    if (tab === 'dioses') {
      body = `<p class="hint">Cada dios de vuestra fe tiene su carácter y os mira a su manera. El favor sube rezando, con ofrendas y sacrificios, cumpliendo lo que piden en sueños y guardando los lugares santos; baja con las herejías y con lo que les ofende. Cuando un dios se mueve, el Máster decide qué hace.</p>
        <div class="rr-stats"><span title="Piedad: se gana con la devoción y se gasta en guerras santas y órdenes">🕯 Piedad <b>${fmt(v.piety)}</b></span>${v.sect ? `<span title="Vuestro reino sigue una fe cismática">⚡ ${esc(v.sect)}</span>` : ''}</div>
        ${v.quests.length ? `<div class="rr-quests">${v.quests.map((q) => {
          const g = v.pantheon.find((x) => x.id === q.god);
          return `<div class="th-call">🌙 <b>${esc(g?.name ?? '?')}</b> os pidió en sueños ${esc(QUEST_NAMES[q.kind])}, antes de que acabe el año ${q.until}.</div>`;
        }).join('')}</div>` : ''}
        <div class="rr-gods">${v.pantheon.map((g) => {
          const d = DOMAINS[g.domain];
          const pct = (g.favor + 100) / 2;
          return `<div class="rr-god ${v.patron === g.id ? 'patron' : ''}" style="--gc:${d.color}">
            <div class="rr-god-head"><span class="rr-gi">${d.icon}</span><div><b>${esc(g.name)}</b><small>${esc(g.epithet)}</small></div></div>
            <small>Dios${g.female ? 'a' : ''} de ${esc(d.name)} · ${esc(TEMPERAMENTS[g.temperament].name)} · su símbolo: ${esc(g.symbol)}</small>
            <div class="rr-bar" title="Favor: ${g.favor}"><i style="width:${pct}%;background:${g.favor >= 0 ? '#5d8a3a' : '#a8322a'}"></i></div>
            <small class="rr-fav">${g.favor >= 50 ? 'Os ama' : g.favor >= 15 ? 'Os mira con agrado' : g.favor > -15 ? 'Indiferente' : g.favor > -50 ? 'Ofendid' + (g.female ? 'a' : 'o') : 'Furios' + (g.female ? 'a' : 'o')} (${g.favor})</small>
            <div class="rr-acts"><button data-pray="${g.id}" title="${esc(TEMPERAMENTS[g.temperament].desc)} Una vez al año." ${v.done.includes(`rezar:${g.id}`) ? 'disabled' : ''}>🙏 ${v.done.includes(`rezar:${g.id}`) ? 'Rezado' : 'Rezar'}</button><button data-offer="${g.id}" title="Una vez al año" ${v.done.includes(`ofrenda:${g.id}`) ? 'disabled' : ''}>🪙 ${v.done.includes(`ofrenda:${g.id}`) ? 'Ofrecido' : 'Ofrenda'}</button><button data-sac="${g.id}" title="Cuesta 120 de oro y algo de contento en la capital. Uno al año para todo el panteón." ${v.done.includes('sacrificio') ? 'disabled' : ''}>🔥 Sacrificio</button>${v.patron === g.id ? '<span class="rr-patron">★ Patrón</span>' : `<button data-patron="${g.id}" title="El dios patrón de la Corona: su favor crece cada año si la piedad es alta">★ Patrón</button>`}</div>
          </div>`;
        }).join('')}</div>
        <div class="hud-label">El panteón: amores, rivalidades y guerras</div>
        <div class="rr-rels">${v.relations.filter((x) => !['esposos', 'padre', 'hermanos'].includes(x.kind)).map((x) => { const a = v.pantheon.find((g) => g.id === x.a), b = v.pantheon.find((g) => g.id === x.b); return a && b ? `<span class="rr-rel k-${x.kind}" title="Desde el año ${x.since || 'de los tiempos'}">${RELATION_NAMES[x.kind].icon} ${x.kind === 'padre' ? `<b>${esc(a.name)}</b>, ${a.female ? 'madre' : 'padre'} de <b>${esc(b.name)}</b>` : `<b>${esc(a.name)}</b> y <b>${esc(b.name)}</b>: ${RELATION_NAMES[x.kind].name}`}</span>` : ''; }).join('') || '<span class="hint">Nada que contar… de momento.</span>'}</div>
        <p class="hint">Honrar a un dios ofende a sus rivales y, más aún, a sus enemigos en guerra. Si el dios patrón de vuestra Corona está en guerra con el de otro reino de vuestra fe, sus fieles acabarán en medio.</p>
        ${v.gossip.length ? `<div class="hud-label">☁ Rumores del cielo</div><ul class="rr-gossip">${v.gossip.map((g) => `<li><b>${esc(g.title)}</b> <small>(${g.year})</small><br>${esc(g.text)}</li>`).join('')}</ul>` : ''}
        <div class="le-actions"><label>Oro para las ofrendas <input type="number" class="rr-gold" min="50" max="1000" step="50" value="100"></label></div>
        ${v.champions.length ? `<div class="hud-label">Elegidos de los dioses</div><ul>${v.champions.map((ch) => `<li>🌟 ${esc(ch.name)}, ${ch.kind === 'campeon' ? 'campeón' : 'santo'} de ${esc(v.pantheon.find((g) => g.id === ch.god)?.name ?? '?')} desde ${ch.since}</li>`).join('')}</ul>` : ''}`;
    } else if (tab === 'fe') {
      body = `<div class="hud-label">Lugares santos de vuestra fe</div>
        <ul class="rr-list">${v.holySites.map((h) => `<li><b>${esc(h.name)}</b> en ${esc(pname(h.province))}, donde se guarda ${esc(h.relic)}. En manos de <b>${esc(h.ownerName)}</b>.
          ${h.owner !== null && h.owner !== countryId ? `<button data-hw="${h.province}" title="Cuesta ${HOLY_WAR_PIETY} de piedad: guerra con ${esc(h.ownerName)} y +10 % de ataque contra él durante 5 años">⚔ Guerra santa</button>` : ''}</li>`).join('') || '<li>Vuestra fe aún no tiene lugares santos.</li>'}</ul>
        ${v.holyWars.length ? `<p>${v.holyWars.map((w) => `⚔ Guerra santa de ${esc(cname(w.attacker))} contra ${esc(cname(w.defender))} por ${esc(pname(w.site))} (hasta ${w.until})`).join('<br>')}</p>` : ''}
        <div class="hud-label">Herejías</div>
        ${v.heresies.length ? v.heresies.map((h) => `<div class="th-coal"><b>${esc(h.name)}</b> · profeta: ${esc(h.prophet)}<br><small>${esc(h.doctrine)}</small><br><small>Se extiende por ${h.provinces.length} provincias${h.mine.length ? `, ${h.mine.length} vuestras` : ''}.</small>
          ${h.mine.length ? `<div class="le-actions"><select data-hp="${h.id}">${h.mine.map((p) => `<option value="${p}">${esc(pname(p))}</option>`).join('')}</select><button data-persec="${h.id}" title="Cuesta ${PERSECUTE_COST} de oro y baja el contento; 7 de cada 10 veces la apaga allí">🔥 Perseguir</button></div>` : ''}</div>`).join('') : '<p class="hint">No hay herejías en vuestra fe. Nacen donde el pueblo está descontento.</p>'}
        <div class="hud-label">Órdenes sagradas</div>
        <ul class="rr-list">${v.orders.map((o) => `<li><b>${esc(o.name)}</b> (${o.kind === 'caballeros' ? 'caballeros' : 'monjes'}), ${esc(o.master)}. ${o.hiredBy !== null && o.until >= world.turn.year ? `Sirve a ${esc(cname(o.hiredBy))} hasta ${o.until}.` : `<button data-order="${o.id}" title="${o.kind === 'caballeros' ? 'Un ejército de 1.000 caballeros y sargentos con la bendición de los dioses' : 'Apagan una herejía al año en vuestras tierras y alegran la capital'}">Contratar (${ORDER_COST[o.kind].gold} oro y ${ORDER_COST[o.kind].piety} de piedad, 5 años)</button>`}</li>`).join('')}</ul>`;
    } else if (tab === 'corte') {
      const kings = [...world.countries.values()].filter((o) => o.id !== countryId && o.ownerId);
      const heirs = r?.heirs ?? [];
      const used = (k: string) => v.used.includes(k as never);
      body = `<p class="rr-mood">${moodText} · salud ${fmt(r?.health ?? 85)} · estrés ${fmt(r?.stress ?? 20)}${r?.wounds?.length ? ` · ${r.wounds.map(esc).join(', ')}` : ''}</p>
        <div class="rr-court">
          <div class="rr-card"><b>${COURT_ACTIONS.festin.icon} ${COURT_ACTIONS.festin.name}</b><small>${esc(COURT_ACTIONS.festin.desc)}</small>
            <select class="rr-guests" multiple size="3" title="Invitados (hasta 3)">${kings.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select>
            <button data-court="festin" ${used('festin') ? 'disabled' : ''}>${used('festin') ? 'Ya este año' : `Celebrar (${COURT_ACTIONS.festin.gold} oro)`}</button></div>
          <div class="rr-card"><b>${COURT_ACTIONS.duelo.icon} ${COURT_ACTIONS.duelo.name}</b><small>${esc(COURT_ACTIONS.duelo.desc)}</small>
            <button data-court="duelo" ${used('duelo') ? 'disabled' : ''}>${used('duelo') ? 'Ya este año' : 'Desenvainar'}</button></div>
          <div class="rr-card"><b>${COURT_ACTIONS.educar.icon} ${COURT_ACTIONS.educar.name}</b><small>${esc(COURT_ACTIONS.educar.desc)}</small>
            ${heirs.length ? `<select class="rr-heir">${heirs.map((h, i) => `<option value="${i}">${esc(h.name)} (${h.age})${h.education ? ` · ${esc(h.education)}` : ''}</option>`).join('')}</select>
            <select class="rr-focus">${Object.entries(EDUCATION_FOCUS).map(([k, f]) => `<option value="${k}">${esc(f.name)}: ${esc(f.tutor)}</option>`).join('')}</select>
            <button data-court="educar" ${used('educar') ? 'disabled' : ''}>${used('educar') ? 'Ya este año' : `Elegir maestro (${COURT_ACTIONS.educar.gold} oro)`}</button>` : '<small>No tenéis herederos.</small>'}</div>
          <div class="rr-card"><b>${COURT_ACTIONS.consorte.icon} ${COURT_ACTIONS.consorte.name}</b><small>${esc(COURT_ACTIONS.consorte.desc)}</small>
            <select class="rr-for"><option value="">Para el rey${r?.consort ? ' (ya casado)' : ''}</option>${heirs.map((h, i) => `<option value="${i}">Para ${esc(h.name)}${h.spouse ? ` (casado con ${esc(h.spouse)})` : ''}</option>`).join('')}</select>
            <div class="rr-suitors">${v.suitors.map((s, i) => `<label><input type="radio" name="suitor" value="${i}" ${i === 0 ? 'checked' : ''}> <b>${esc(s.name)}</b>, ${s.age} años, ${esc(s.origin)}; ${esc(s.quality)}. Dote: ${s.dowry} oro.</label>`).join('')}</div>
            <button data-court="consorte" ${used('consorte') ? 'disabled' : ''}>${used('consorte') ? 'Ya este año' : `Casar (${COURT_ACTIONS.consorte.gold} oro)`}</button></div>
        </div>`;
    } else {
      const j = v.journey;
      const ongoing = j && !j.done;
      const holy = v.holySites.map((h) => h.province);
      const capitals = [...world.countries.values()].filter((o) => o.id !== countryId && o.capital !== null && o.ownerId).map((o) => o.capital!) as number[];
      const mine = [...world.provinces.values()].filter((p) => p.countryId === countryId).map((p) => p.id);
      const all = [...world.provinces.values()].map((p) => p.id);
      const targets: Record<string, number[]> = { holy, court: capitals, own: mine, any: all };
      body = ongoing
        ? `<p>El rey está de viaje: <b>${JOURNEYS[j!.kind].icon} ${esc(JOURNEYS[j!.kind].name)}</b> a ${esc(pname(j!.target))}, etapa ${j!.stages.length} de ${j!.total}.</p>
           <button class="ck-opt on rr-continue">Seguir el viaje →</button>
           <ol class="rr-past">${j!.stages.filter((s) => s.outcome).map((s) => `<li><b>${esc(s.title)}</b>: ${esc(s.outcome!)}</li>`).join('')}</ol>`
        : `<p class="hint">Un viaje al año. Dura de 3 a 5 etapas, según lo lejos que vaya el rey; en cada una decidís, y lo que pase no se sabe hasta elegir. Mientras viaja, el séquito se ve en el mapa.</p>
           ${v.journeyUsed ? '<p>El rey ya ha viajado este año.</p>' : ''}
           ${j?.done ? `<p>Último viaje: ${esc(JOURNEYS[j.kind].name)} a ${esc(pname(j.target))}.</p>` : ''}
           <div class="rr-journeys">${(Object.keys(JOURNEYS) as JourneyKind[]).map((k) => {
             const d = JOURNEYS[k];
             const opts = targets[d.target].slice().sort((a, b) => pname(a).localeCompare(pname(b)));
             return `<div class="rr-card"><b>${d.icon} ${esc(d.name)}</b><small>${esc(d.desc)}</small>
               <select class="rr-dest" data-k="${k}">${opts.map((p) => `<option value="${p}">${esc(pname(p))}${d.target === 'court' ? ` (${esc(cname(world.provinces.get(p)?.countryId ?? null))})` : ''}</option>`).join('') || '<option value="">— sin destinos —</option>'}</select>
               <button data-journey="${k}" ${v.journeyUsed || !opts.length ? 'disabled' : ''}>Partir (${d.cost} oro)</button></div>`;
           }).join('')}</div>`;
    }
    box.innerHTML = `
      <div class="re-head"><div class="hud-title">👑 CORTE Y DIOSES · ${esc((c?.name ?? '').toUpperCase())}</div><button class="close" aria-label="Cerrar">✕</button></div>
      <div class="ns-tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="rr-msg">${esc(msg)}</p>
      <div class="rr-body">${body}</div>`;
    msg = '';
    box.querySelector('.close')!.addEventListener('click', close);
    box.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      tab = b.dataset.tab!;
      void render();
    }));
    const on = (sel: string, fn: (el: HTMLElement) => void) => box.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));
    const worship = (god: string, kind: 'rezar' | 'ofrenda' | 'sacrificio') => {
      const g = v.pantheon.find((x) => x.id === god)!;
      const gold = Number(box.querySelector<HTMLInputElement>('.rr-gold')?.value) || 100;
      const label = kind === 'rezar' ? 'Pasar la noche en vela' : kind === 'ofrenda' ? `Ofrecer ${gold} de oro` : 'Ordenar el sacrificio';
      eventWindow({
        world,
        countryId,
        title: `${g.name}, ${g.epithet}`,
        scene: kind === 'rezar' ? 'prayer' : kind === 'ofrenda' ? 'offering' : 'sacrifice',
        opts: sceneOpts(world, countryId, { god: { color: DOMAINS[g.domain].color, icon: DOMAINS[g.domain].icon, female: g.female } }),
        text: `El templo de ${g.name} está en silencio. Los sacerdotes esperan la voluntad del rey.`,
        options: [{ id: 'go', label }, { id: 'no', label: 'Mejor no' }],
        choose: async (id) => {
          if (id === 'no') return null;
          const res = await request<{ title: string; text: string; scene: string }>(socket, 'divine:worship', { god, kind, gold });
          return { outcome: res.text };
        },
        onClose: () => void render(),
      });
    };
    on('[data-pray]', (el) => worship(el.dataset.pray!, 'rezar'));
    on('[data-offer]', (el) => worship(el.dataset.offer!, 'ofrenda'));
    on('[data-sac]', (el) => worship(el.dataset.sac!, 'sacrificio'));
    on('[data-patron]', async (el) => {
      try {
        await request(socket, 'divine:patron', { god: el.dataset.patron });
        msg = 'La Corona tiene nuevo dios patrón.';
      } catch (err) {
        msg = (err as Error).message;
      }
      void render();
    });
    const simple = async (event: 'divine:holyWar' | 'divine:hireOrder' | 'divine:persecute', payload: Record<string, number>) => {
      try {
        msg = await request<string>(socket, event, payload as never);
      } catch (err) {
        msg = (err as Error).message;
      }
      void render();
    };
    on('[data-hw]', (el) => {
      if (confirm('¿Proclamar la guerra santa? Será la guerra con ese reino.')) void simple('divine:holyWar', { site: Number(el.dataset.hw) });
    });
    on('[data-order]', (el) => void simple('divine:hireOrder', { id: Number(el.dataset.order) }));
    on('[data-persec]', (el) => {
      const sel = box.querySelector<HTMLSelectElement>(`[data-hp="${el.dataset.persec}"]`);
      if (sel) void simple('divine:persecute', { heresy: Number(el.dataset.persec), province: Number(sel.value) });
    });
    on('[data-court]', (el) => {
      const kind = el.dataset.court!;
      const payload: Record<string, unknown> = { kind };
      if (kind === 'festin') payload.guests = [...box.querySelectorAll<HTMLOptionElement>('.rr-guests option:checked')].map((o) => Number(o.value)).slice(0, 3);
      if (kind === 'educar') {
        payload.heir = Number(box.querySelector<HTMLSelectElement>('.rr-heir')?.value);
        payload.focus = box.querySelector<HTMLSelectElement>('.rr-focus')?.value;
      }
      if (kind === 'consorte') {
        payload.suitor = Number(box.querySelector<HTMLInputElement>('input[name=suitor]:checked')?.value ?? 0);
        const f = box.querySelector<HTMLSelectElement>('.rr-for')?.value;
        payload.forHeir = f ? Number(f) : null;
      }
      const d = COURT_ACTIONS[kind as keyof typeof COURT_ACTIONS];
      eventWindow({
        world,
        countryId,
        title: `${d.icon} ${d.name}`,
        scene: kind === 'educar' ? 'study' : kind === 'consorte' ? 'wedding' : kind,
        text: d.desc,
        options: [{ id: 'go', label: kind === 'duelo' ? 'Que traigan las espadas' : kind === 'festin' ? 'Que empiece el banquete' : kind === 'educar' ? 'Que empiecen las lecciones' : 'Que repiquen las campanas' }, { id: 'no', label: 'Mejor otro día' }],
        choose: async (id) => {
          if (id === 'no') return null;
          const res = await request<{ title: string; scene: string; text: string; effects: string[] }>(socket, 'court:act', payload as never);
          return { outcome: res.text, effects: res.effects };
        },
        onClose: () => void render(),
      });
    });
    on('[data-journey]', async (el) => {
      const k = el.dataset.journey!;
      const target = Number(box.querySelector<HTMLSelectElement>(`.rr-dest[data-k="${k}"]`)?.value);
      if (!target) return;
      try {
        const j = await request<import('@risk/shared').Journey>(socket, 'journey:start', { kind: k, target });
        close();
        playJourneyStage(socket, world, countryId, j.stages[j.stages.length - 1]);
      } catch (err) {
        msg = (err as Error).message;
        void render();
      }
    });
    on('.rr-continue', () => {
      const j = v.journey!;
      close();
      playJourneyStage(socket, world, countryId, j.stages[j.stages.length - 1]);
    });
  };
  await render();
}
