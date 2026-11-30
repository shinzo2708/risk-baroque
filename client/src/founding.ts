import { randomAvatar, RULER_TITLES, type Country, type Ruler } from '@risk/shared';
import { helpButton } from './wiki';
import { animateAvatar } from './avatar';
import { flagCanvas, flagDesigner } from './flag';
import { esc, request, type GameSocket } from './net';
import { openRulerEditor } from './rulerEditor';
import type { WorldModel } from './world';

/** ¿Le falta al rey fundar su reino (pre-tutorial) o elegir capital? */
export function needsFounding(world: WorldModel, countryId: number | null): boolean {
  const c = countryId !== null ? world.countries.get(countryId) : undefined;
  return !!c && !!c.ownerId && (!c.founded || c.capital === null);
}

/** Formas de gobierno para el nombre del país: se cambia la primera palabra. */
const FORMS = ['Reino', 'Imperio', 'Ducado', 'Gran Ducado', 'Principado', 'Sultanato', 'Señorío', 'Marca', 'Condado', 'República', 'Confederación', 'Zarato'];

let open = false;

/**
 * Pre-tutorial: la primera vez que un rey entra con su reino, lo funda en
 * cinco pasos (su rey, la bandera, el nombre del país, la capital y la
 * ceremonia). Es gratis y solo una vez. Si ya lo tenía hecho, se lo salta.
 */
export function openFounding(socket: GameSocket, world: WorldModel, countryId: number): Promise<void> {
  const c0 = world.countries.get(countryId);
  if (!c0 || !c0.ruler || open) return Promise.resolve();
  open = true;
  // Si el reino ya estaba fundado y solo le falta la capital, va directo a ese paso.
  const onlyCapital = !!c0.founded;
  const draft: { ruler: Ruler; flag: string; name: string; capital: number | null; city: string } = {
    ruler: structuredClone(c0.ruler),
    flag: c0.flag,
    name: c0.name,
    capital: c0.capital,
    city: c0.capital !== null ? (world.provinces.get(c0.capital)?.city ?? '') : '',
  };
  const steps = onlyCapital ? ['capital', 'done'] : ['ruler', 'flag', 'name', 'capital', 'done'];
  const TITLES: Record<string, string> = { ruler: 'Tu rey', flag: 'Tu bandera', name: 'Tu reino', capital: 'Tu capital', done: 'La fundación' };
  let i = 0;

  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal founding-modal';
    overlay.innerHTML = `<div class="modal-box founding" role="dialog" aria-label="Funda tu reino">
      <div class="re-head"><div class="hud-title">FUNDA TU REINO</div>${helpButton('inicio', '📖 Guía del reino')}</div>
      <div class="guide-dots">${steps.map(() => '<i></i>').join('')}</div>
      <div class="fd-step"></div>
      <div class="le-actions"><span class="re-msg fd-msg"></span><button class="fd-back">← Atrás</button><button class="fd-next on">Siguiente →</button></div>
    </div>`;
    document.body.append(overlay);
    const body = overlay.querySelector<HTMLElement>('.fd-step')!;
    const msg = overlay.querySelector<HTMLElement>('.fd-msg')!;
    const next = overlay.querySelector<HTMLButtonElement>('.fd-next')!;
    const back = overlay.querySelector<HTMLButtonElement>('.fd-back')!;
    let stopAnim: () => void = () => {};

    const close = () => {
      stopAnim();
      overlay.remove();
      open = false;
      resolve();
    };

    const portrait = (host: HTMLElement) => {
      stopAnim();
      const cv = host.querySelector<HTMLCanvasElement>('canvas.fd-avatar');
      if (cv) stopAnim = animateAvatar(cv, () => draft.ruler.avatar, 4);
    };

    const render = () => {
      const step = steps[i];
      msg.textContent = '';
      overlay.querySelectorAll('.guide-dots i').forEach((d, j) => d.classList.toggle('on', j === i));
      back.disabled = i === 0;
      next.textContent = step === 'done' ? '👑 Fundar el reino' : 'Siguiente →';
      const c = world.countries.get(countryId)!;
      if (step === 'ruler') {
        body.innerHTML = `<p class="fd-lead">Antes que nada, el reino necesita un rey. ¿Quién se sienta en el trono?</p>
          <div class="fd-ruler">
            <div><canvas class="fd-avatar avatar big" width="256" height="256"></canvas>
              <div class="row wrap"><button class="fd-dice">🎲 Otro retrato</button><button class="fd-dress">🎨 Vestirlo a fondo</button></div></div>
            <div class="fd-fields">
              <label>Título <select class="fd-title">${RULER_TITLES.map((t) => `<option ${t === draft.ruler.title ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
              <label>Nombre <input class="fd-name" maxlength="40" value="${esc(draft.ruler.name)}"></label>
              <label>Edad <input class="fd-age" type="number" min="14" max="110" value="${draft.ruler.age}"></label>
              <p class="hint">Con «Vestirlo a fondo» eliges cara, pelo, corona y ropa, sus rasgos y su familia.</p>
            </div>
          </div>`;
        portrait(body);
        body.querySelector('.fd-title')!.addEventListener('change', (e) => (draft.ruler.title = (e.target as HTMLSelectElement).value));
        body.querySelector('.fd-name')!.addEventListener('input', (e) => (draft.ruler.name = (e.target as HTMLInputElement).value));
        body.querySelector('.fd-age')!.addEventListener('input', (e) => (draft.ruler.age = Math.max(14, Math.min(110, Math.round(Number((e.target as HTMLInputElement).value) || 30)))));
        body.querySelector('.fd-dice')!.addEventListener('click', () => {
          draft.ruler.avatar = randomAvatar(Math.random);
        });
        body.querySelector('.fd-dress')!.addEventListener('click', async () => {
          // El editor completo guarda por su cuenta; primero se guarda lo que ya hay.
          try {
            await request(socket, 'ruler:update', { countryId, ruler: draft.ruler });
          } catch (err) {
            msg.textContent = (err as Error).message;
            return;
          }
          const live = world.countries.get(countryId);
          if (!live?.ruler) return;
          overlay.style.display = 'none';
          openRulerEditor(socket, { ...live, ruler: structuredClone(draft.ruler) } as Country, () => {
            overlay.style.display = '';
            // El rey ya guardado (con lo que se haya retocado) pasa al borrador.
            setTimeout(() => {
              const r = world.countries.get(countryId)?.ruler;
              if (r) draft.ruler = structuredClone(r);
              render();
            }, 250);
          });
        });
      } else if (step === 'flag') {
        body.innerHTML = `<p class="fd-lead">Ahora, el estandarte que ondeará sobre tus ejércitos y tus castillos. Elige una plantilla, sus colores y un emblema; después puedes retocarla píxel a píxel.</p><div class="fd-flag"></div>`;
        body.querySelector('.fd-flag')!.append(flagDesigner(draft.flag, async () => true, (f) => (draft.flag = f)));
      } else if (step === 'name') {
        const form = FORMS.find((f) => draft.name.startsWith(f + ' ')) ?? '';
        body.innerHTML = `<p class="fd-lead">¿Cómo se llama tu reino? La primera palabra dice cómo se gobierna.</p>
          <div class="fd-forms">${FORMS.map((f) => `<button data-form="${f}" class="${f === form ? 'on' : ''}">${f}</button>`).join('')}</div>
          <label class="fd-big">Nombre del país <input class="fd-cname" maxlength="40" value="${esc(draft.name)}"></label>
          <div class="fd-preview"></div>`;
        const input = body.querySelector<HTMLInputElement>('.fd-cname')!;
        const preview = () => {
          const pv = body.querySelector<HTMLElement>('.fd-preview')!;
          pv.innerHTML = '';
          pv.append(flagCanvas(draft.flag, 4));
          const t = document.createElement('b');
          t.textContent = draft.name || '—';
          pv.append(t);
        };
        preview();
        input.addEventListener('input', () => {
          draft.name = input.value;
          preview();
        });
        body.querySelectorAll<HTMLButtonElement>('[data-form]').forEach((b) =>
          b.addEventListener('click', () => {
            const cur = FORMS.find((f) => draft.name.startsWith(f + ' '));
            const rest = cur ? draft.name.slice(cur.length + 1) : draft.name.replace(/^\S+\s+(de\s+)?/i, '');
            draft.name = `${b.dataset.form} de ${rest.replace(/^de\s+/i, '')}`.slice(0, 40);
            render();
          }),
        );
      } else if (step === 'capital') {
        const own = [...world.provinces.values()].filter((p) => p.countryId === countryId).sort((a, b) => b.population - a.population);
        if (draft.capital === null && own.length) {
          draft.capital = own[0].id;
          draft.city = own[0].city;
        }
        body.innerHTML = `<p class="fd-lead">Toda corona necesita una capital: allí vive la corte y desde allí se gobierna. ${own.length ? 'Elige entre tus provincias y ponle nombre a la ciudad.' : 'Aún no tienes provincias; el Máster te las dará.'}</p>
          ${own.length ? `<div class="fd-caps">${own.slice(0, 12).map((p) => `<button data-cap="${p.id}" class="${p.id === draft.capital ? 'on' : ''}"><b>${esc(p.name)}</b><small>${esc(p.city)} · ${new Intl.NumberFormat('es-ES').format(p.population)} almas</small></button>`).join('')}</div>
          <label class="fd-big">Nombre de la ciudad <input class="fd-city" maxlength="40" value="${esc(draft.city)}"></label>` : ''}`;
        body.querySelectorAll<HTMLButtonElement>('[data-cap]').forEach((b) =>
          b.addEventListener('click', () => {
            draft.capital = Number(b.dataset.cap);
            draft.city = world.provinces.get(draft.capital)?.city ?? '';
            render();
          }),
        );
        body.querySelector('.fd-city')?.addEventListener('input', (e) => (draft.city = (e.target as HTMLInputElement).value));
      } else {
        const cap = draft.capital !== null ? world.provinces.get(draft.capital) : undefined;
        body.innerHTML = `<div class="fd-done">
            <canvas class="fd-avatar avatar big" width="256" height="256"></canvas>
            <div class="fd-done-text">
              <div class="fd-flagbox"></div>
              <p class="fd-proclaim">Hoy se funda <b>${esc(draft.name)}</b>. Lo gobierna ${esc(draft.ruler.title)} <b>${esc(draft.ruler.name)}</b>${cap ? `, desde su corte en <b>${esc(draft.city || cap.city)}</b> (${esc(cap.name)})` : ''}.</p>
              <p class="hint">Todo esto se podrá cambiar más adelante desde «Mi reino», pero cuando la partida haya empezado costará oro.</p>
            </div>
          </div>`;
        body.querySelector('.fd-flagbox')!.append(flagCanvas(draft.flag, 4));
        portrait(body);
        if (onlyCapital) {
          body.querySelector<HTMLElement>('.fd-avatar')!.style.display = 'none';
        }
      }
      if (step !== 'ruler' && step !== 'done') {
        stopAnim();
        stopAnim = () => {};
      }
    };

    back.addEventListener('click', () => {
      i = Math.max(0, i - 1);
      render();
    });
    next.addEventListener('click', async () => {
      const step = steps[i];
      if (step === 'ruler' && !draft.ruler.name.trim()) return void (msg.textContent = 'Tu rey necesita un nombre.');
      if (step === 'name' && !draft.name.trim()) return void (msg.textContent = 'Tu reino necesita un nombre.');
      if (step === 'capital' && draft.capital === null) return void (msg.textContent = 'Elige una capital.');
      if (step !== 'done') {
        i++;
        return render();
      }
      next.disabled = true;
      try {
        await request(socket, 'country:found', {
          countryId,
          ...(onlyCapital ? {} : { ruler: draft.ruler, flag: draft.flag, name: draft.name.trim() }),
          capital: draft.capital ?? undefined,
          city: draft.city.trim() || undefined,
        });
        close();
      } catch (err) {
        msg.textContent = (err as Error).message;
        next.disabled = false;
      }
    });
    render();
  });
}
