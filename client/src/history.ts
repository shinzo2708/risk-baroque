import type { HistoryFrame } from '@risk/shared';
import { request, type GameSocket } from './net';
import type { WorldModel } from './world';
import type { MapScene } from './scenes/MapScene';
import { openEpochs } from './epochs';

/**
 * Historia del mapa: una barra con los años pasados; al moverla, el mapa
 * político muestra de quién era cada provincia ese año, con sus conquistas,
 * batallas, escenas y titulares. ▶ lo repite solo y 🎬 lo graba en vídeo
 * (WebM) para compartirlo en Discord.
 */
export async function openHistory(socket: GameSocket, world: WorldModel, root: HTMLElement, notify: (m: string, err?: boolean) => void, scene: () => MapScene | null = () => null) {
  if (root.querySelector('.history-bar')) return;
  let years: number[];
  try {
    years = await request<number[]>(socket, 'history:years');
  } catch (err) {
    return notify((err as Error).message, true);
  }
  if (!years.length) return notify('Todavía no ha pasado ningún año: no hay historia que ver.');
  const bar = document.createElement('div');
  bar.className = 'hud-panel history-bar';
  bar.innerHTML = `<div class="hud-title">📜 HISTORIA DEL MAPA</div>
    <div class="row"><button class="h-play" title="Reproducir">▶</button><input class="h-range" type="range" min="0" max="${years.length}" value="${years.length}"><b class="h-year"></b></div>
    <p class="h-news hint"></p>
    <div class="row"><button class="h-rec" title="Graba el repaso año a año en vídeo para compartirlo">🎬 Grabar vídeo</button><button class="h-epochs" title="Las Edades que se cierran cada 10 años">📜 Épocas</button><button class="h-close">Volver al presente</button></div>`;
  root.append(bar);
  const range = bar.querySelector<HTMLInputElement>('.h-range')!;
  const label = bar.querySelector<HTMLElement>('.h-year')!;
  const news = bar.querySelector<HTMLElement>('.h-news')!;
  const playBtn = bar.querySelector<HTMLButtonElement>('.h-play')!;
  const recBtn = bar.querySelector<HTMLButtonElement>('.h-rec')!;
  const cache = new Map<number, HistoryFrame>();
  let playing: number | null = null;
  const frameOf = async (y: number) => {
    let f = cache.get(y);
    if (!f) {
      f = await request<HistoryFrame>(socket, 'history:owners', { year: y });
      cache.set(y, f);
    }
    return f;
  };
  const show = async () => {
    const i = Number(range.value);
    if (i >= years.length) {
      label.textContent = 'Hoy';
      news.textContent = '';
      world.setHistory(null);
      scene()?.historyOverlay(null);
      return;
    }
    const y = years[i];
    label.textContent = `Año ${y}`;
    try {
      const f = await frameOf(y);
      if (Number(range.value) !== i) return;
      world.setHistory(f);
      scene()?.historyOverlay(f);
      const n = f.conquests?.length ?? 0, b = f.battles?.length ?? 0;
      news.textContent = `${b} ${b === 1 ? 'batalla' : 'batallas'} · ${n} ${n === 1 ? 'provincia cambia' : 'provincias cambian'} de dueño${f.headlines?.length ? ` · ${f.headlines[0]}` : ''}`;
    } catch (err) {
      notify((err as Error).message, true);
    }
  };
  range.addEventListener('input', () => void show());
  const stop = () => {
    if (playing) clearInterval(playing);
    playing = null;
    playBtn.textContent = '▶';
  };
  const play = (ms: number, onEnd?: () => void) => {
    range.value = '0';
    playBtn.textContent = '⏸';
    void show();
    playing = window.setInterval(() => {
      const next = Number(range.value) + 1;
      range.value = String(next);
      void show();
      if (next >= years.length) {
        stop();
        onEnd?.();
      }
    }, ms);
  };
  playBtn.addEventListener('click', () => {
    if (playing) return stop();
    play(1600);
  });
  // Vídeo: se graba el lienzo del mapa mientras se repasa la historia, con el mapa entero a la vista.
  recBtn.addEventListener('click', () => {
    const sc = scene();
    const canvas = sc?.game.canvas;
    if (!sc || !canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) return notify('Este navegador no puede grabar vídeo.', true);
    stop();
    const cam = sc.cameras.main;
    const prev = { zoom: cam.zoom, x: cam.midPoint.x, y: cam.midPoint.y };
    sc.fitWholeMap?.();
    const stream = canvas.captureStream(30);
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `historia-del-mapa-${years[0]}-${years[years.length - 1]}.webm`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      recBtn.disabled = false;
      recBtn.textContent = '🎬 Grabar vídeo';
      cam.setZoom(prev.zoom);
      cam.centerOn(prev.x, prev.y);
      notify('Vídeo listo: se ha descargado. Puedes subirlo a Discord tal cual.');
    };
    recBtn.disabled = true;
    recBtn.textContent = '⏺ Grabando…';
    rec.start(500);
    play(1800, () => window.setTimeout(() => rec.stop(), 1800));
  });
  bar.querySelector('.h-epochs')!.addEventListener('click', () => openEpochs(socket));
  bar.querySelector('.h-close')!.addEventListener('click', () => {
    stop();
    world.setHistory(null);
    scene()?.historyOverlay(null);
    bar.remove();
  });
  range.value = String(Math.max(0, years.length - 1));
  void show();
}
