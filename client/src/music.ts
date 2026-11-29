// Música de ambiente compuesta en el navegador (Web Audio), al estilo barroco:
// clave, bajo continuo, cuerdas y tambores. Nada de archivos de audio: cada
// ambiente tiene su escala, tempo y progresión, y la melodía se genera al vuelo
// con frases que se repiten (A A B A) para que suene a pieza y no a ruido.

export type Mood = 'corte' | 'paz' | 'guerra' | 'fiesta' | 'luto' | 'asedio' | 'invierno' | 'gaceta' | 'mar';

interface MoodDef {
  name: string;
  bpm: number;
  /** Intervalos de la escala en semitonos desde la tónica. */
  scale: number[];
  /** Tónica (MIDI). */
  root: number;
  /** Progresión en grados de la escala (0 = I). */
  progression: number[];
  /** Figura del clave: 'alberti' | 'arpegio' | 'acordes'. */
  keys: 'alberti' | 'arpegio' | 'acordes';
  strings: number; // volumen de las cuerdas (0 = sin cuerdas)
  drums: 0 | 1 | 2; // 0 nada, 1 tambor suave, 2 tambores de guerra
  melody: number; // volumen de la melodía
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 11]; // menor armónica, muy barroca
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

export const MOODS: Record<Mood, MoodDef> = {
  corte: { name: 'Corte', bpm: 84, scale: DORIAN, root: 50, progression: [0, 3, 4, 0, 5, 3, 4, 4], keys: 'alberti', strings: 0.05, drums: 0, melody: 0.07 },
  paz: { name: 'Paz', bpm: 96, scale: MAJOR, root: 55, progression: [0, 4, 5, 3, 0, 3, 4, 0], keys: 'arpegio', strings: 0.035, drums: 0, melody: 0.08 },
  guerra: { name: 'Guerra', bpm: 118, scale: MINOR, root: 45, progression: [0, 5, 3, 4, 0, 5, 6, 4], keys: 'acordes', strings: 0.06, drums: 2, melody: 0.07 },
  fiesta: { name: 'Fiesta', bpm: 132, scale: MAJOR, root: 57, progression: [0, 3, 4, 0, 0, 3, 4, 0], keys: 'arpegio', strings: 0.02, drums: 1, melody: 0.09 },
  luto: { name: 'Luto', bpm: 60, scale: MINOR, root: 43, progression: [0, 5, 3, 4, 0, 3, 4, 0], keys: 'acordes', strings: 0.08, drums: 0, melody: 0.05 },
  asedio: { name: 'Asedio', bpm: 100, scale: MINOR, root: 40, progression: [0, 0, 5, 4, 0, 0, 6, 4], keys: 'acordes', strings: 0.07, drums: 1, melody: 0.05 },
  invierno: { name: 'Invierno', bpm: 72, scale: DORIAN, root: 47, progression: [0, 6, 5, 4, 0, 6, 3, 4], keys: 'arpegio', strings: 0.07, drums: 0, melody: 0.05 },
  mar: { name: 'Mar', bpm: 104, scale: DORIAN, root: 50, progression: [0, 6, 3, 4, 0, 6, 5, 4], keys: 'arpegio', strings: 0.04, drums: 1, melody: 0.075 },
  gaceta: { name: 'Gaceta', bpm: 90, scale: MAJOR, root: 53, progression: [0, 3, 1, 4, 0, 5, 3, 4], keys: 'alberti', strings: 0, drums: 0, melody: 0.06 },
};

const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

class Music {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private reverb!: ConvolverNode;
  private wet!: GainNode;
  private mood: Mood = 'corte';
  private nextTime = 0;
  private step = 0; // corcheas desde el inicio de la pieza
  private timer: number | null = null;
  private phrases: number[][] = [];
  private enabled = false;
  private volume = 0.6;
  private listeners = new Set<() => void>();

  constructor() {
    try {
      this.enabled = localStorage.getItem('rb-music') !== 'off';
      const v = Number(localStorage.getItem('rb-music-vol'));
      if (v >= 0 && v <= 1 && localStorage.getItem('rb-music-vol') !== null) this.volume = v;
    } catch {
      /* sin almacenamiento: valores por defecto */
    }
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private changed() {
    for (const fn of this.listeners) fn();
  }

  isEnabled() {
    return this.enabled;
  }
  getVolume() {
    return this.volume;
  }
  getMood() {
    return this.mood;
  }

  /** El navegador solo deja sonar audio tras un clic: se llama en el primer gesto del usuario. */
  unlock() {
    if (!this.enabled) return;
    this.ensure();
    void this.ctx!.resume();
    if (this.timer === null) this.start();
    // Si el juego está abierto en otra pestaña, esa se calla: solo suena una.
    this.channel?.postMessage({ playing: this.id });
  }

  private id = Math.random().toString(36).slice(2);
  private channel: BroadcastChannel | null = (() => {
    try {
      const ch = new BroadcastChannel('rb-music');
      ch.onmessage = (e: MessageEvent<{ playing?: string }>) => {
        if (e.data?.playing && e.data.playing !== this.id) this.stop();
      };
      return ch;
    } catch {
      return null;
    }
  })();

  /** Pestaña oculta: silencio; al volver, sigue sonando (y calla a las demás). */
  visibility(hidden: boolean) {
    if (hidden) this.stop();
    else if (this.enabled && this.ctx) this.unlock();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem('rb-music', on ? 'on' : 'off');
    } catch {
      /* */
    }
    if (on) this.unlock();
    else this.stop();
    this.changed();
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem('rb-music-vol', String(this.volume));
    } catch {
      /* */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.1);
  }

  private base: Mood = 'corte';
  private overlay: { mood: Mood; until: number } | null = null;
  private overlayTimer: number | null = null;

  /** Ambiente de fondo (lo decide el estado de la partida). */
  setBase(m: Mood) {
    this.base = m;
    if (!this.overlay) this.setMood(m);
  }

  /** Ambiente temporal encima del de fondo (ms = 0: hasta que se quite). */
  pushOverlay(m: Mood, ms = 0) {
    this.overlay = { mood: m, until: ms ? Date.now() + ms : Infinity };
    if (this.overlayTimer !== null) window.clearTimeout(this.overlayTimer);
    if (ms) this.overlayTimer = window.setTimeout(() => this.popOverlay(m), ms);
    this.setMood(m);
  }

  popOverlay(m: Mood) {
    if (this.overlay?.mood !== m) return;
    this.overlay = null;
    this.setMood(this.base);
  }

  /** Cambia de ambiente con un fundido corto. */
  setMood(m: Mood) {
    if (m === this.mood) return;
    this.mood = m;
    this.phrases = [];
    this.step = 0;
    if (this.ctx && this.timer !== null) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0, t, 0.25);
      this.master.gain.setTargetAtTime(this.volume * 0.5, t + 1, 0.4);
      this.nextTime = t + 1;
    }
    this.changed();
  }

  private ensure() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume * 0.5;
    // Reverberación de sala: ruido que se apaga.
    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.2;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    this.reverb.buffer = buf;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    this.master.connect(ctx.destination);
    this.master.connect(this.reverb);
    this.reverb.connect(this.wet);
    this.wet.connect(ctx.destination);
  }

  private start() {
    if (this.timer !== null) return;
    this.nextTime = this.ctx!.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private stop() {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    void this.ctx?.suspend();
  }

  // --- instrumentos ---

  /** Clave: dos ondas cuadradas un pelo desafinadas, filtro y caída rápida. */
  private harpsichord(midi: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(4200, t);
    f.frequency.exponentialRampToValueAtTime(900, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur * 1.6);
    for (const det of [-4, 5]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = midiToHz(midi);
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur * 1.7);
    }
    f.connect(g);
    g.connect(this.master);
  }

  private bass(midi: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = midiToHz(midi);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Cuerdas: sierras suaves con ataque lento (acordes largos). */
  private strings(midis: number[], t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1400;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0, t + dur);
    for (const m of midis) {
      for (const det of [-7, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiToHz(m);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
    f.connect(g);
    g.connect(this.master);
  }

  /** Tambor: golpe grave con un poco de ruido (redoble de guerra). */
  private drum(t: number, vol: number, low = true) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(low ? 110 : 190, t);
    o.frequency.exponentialRampToValueAtTime(low ? 45 : 90, t + 0.18);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.3);
    const n = ctx.createBufferSource();
    const b = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = b;
    const ng = ctx.createGain();
    ng.gain.value = vol * 0.35;
    n.connect(ng);
    ng.connect(this.master);
    n.start(t);
  }

  // --- composición ---

  private degree(def: MoodDef, deg: number, octave = 0): number {
    const s = def.scale;
    const o = Math.floor(deg / s.length);
    const i = ((deg % s.length) + s.length) % s.length;
    return def.root + s[i] + 12 * (o + octave);
  }

  /** Frase de 8 corcheas por compás × 2 compases, sobre notas de la escala, con tendencia a las del acorde. */
  private makePhrase(def: MoodDef, chordDeg: number): number[] {
    const notes: number[] = [];
    let cur = chordDeg + 7 + (Math.random() < 0.5 ? 2 : 4);
    for (let i = 0; i < 16; i++) {
      if (i % 4 === 0) {
        // En los tiempos fuertes, nota del acorde.
        const chordTones = [chordDeg, chordDeg + 2, chordDeg + 4].map((d) => d + 7);
        cur = chordTones.reduce((best, d) => (Math.abs(d - cur) < Math.abs(best - cur) ? d : best), chordTones[0]);
      } else {
        cur += [-1, 1, 1, -1, 2, -2, 0][Math.floor(Math.random() * 7)];
      }
      // Algunas corcheas son silencio o ligadura (-1).
      notes.push(i % 2 === 1 && Math.random() < 0.3 ? -1 : cur);
    }
    return notes;
  }

  private schedule() {
    const ctx = this.ctx!;
    const def = MOODS[this.mood];
    const eighth = 60 / def.bpm / 2;
    while (this.nextTime < ctx.currentTime + 0.15) {
      const t = this.nextTime;
      const bar = Math.floor(this.step / 8);
      const inBar = this.step % 8;
      const chord = def.progression[bar % def.progression.length];
      // Forma A A B A: cada 2 compases una frase; la B se genera aparte.
      const section = Math.floor(bar / 2) % 4;
      const phraseIdx = section === 2 ? 1 : 0;
      if (inBar === 0 && bar % 2 === 0 && (!this.phrases[phraseIdx] || (bar % 16 === 0 && Math.random() < 0.5))) {
        this.phrases[phraseIdx] = this.makePhrase(def, chord);
      }
      // Bajo continuo: tónica del acorde en los tiempos 1 y 3.
      if (inBar % 4 === 0) this.bass(this.degree(def, chord, -1), t, eighth * 3.5, 0.16);
      // Clave.
      const tones = [chord, chord + 2, chord + 4, chord + 7];
      if (def.keys === 'alberti') {
        const pat = [0, 2, 1, 2];
        this.harpsichord(this.degree(def, tones[pat[inBar % 4]]), t, eighth * 1.2, 0.05);
      } else if (def.keys === 'arpegio') {
        const pat = [0, 1, 2, 3, 2, 1, 2, 1];
        this.harpsichord(this.degree(def, tones[pat[inBar]]), t, eighth * 1.1, 0.045);
      } else if (inBar % 2 === 0) {
        for (const d of tones.slice(0, 3)) this.harpsichord(this.degree(def, d), t, eighth * 1.8, 0.03);
      }
      // Melodía.
      const phrase = this.phrases[phraseIdx];
      const note = phrase?.[(bar % 2) * 8 + inBar];
      if (note !== undefined && note >= 0) this.harpsichord(this.degree(def, note, 1), t, eighth * 1.5, def.melody);
      // Cuerdas: un acorde largo por compás.
      if (def.strings && inBar === 0) this.strings(tones.slice(0, 3).map((d) => this.degree(def, d)), t, eighth * 8, def.strings);
      // Tambores.
      if (def.drums === 2) {
        if (inBar === 0 || inBar === 4) this.drum(t, 0.5);
        if (inBar === 6 || inBar === 7) this.drum(t, 0.22, false);
      } else if (def.drums === 1 && (inBar === 0 || inBar === 4)) this.drum(t, 0.18, false);

      this.nextTime += eighth;
      this.step++;
    }
  }
}

export const music = new Music();
// Para depurar desde la consola del navegador.
(window as unknown as { __rbMusic: Music }).__rbMusic = music;

/** Botón de música (abajo a la izquierda): encender/apagar, volumen y ambiente que suena. */
export function mountMusicButton() {
  const box = document.createElement('div');
  box.className = 'music-ctl';
  document.body.append(box);
  const render = () => {
    box.innerHTML = `
      <button class="mc-toggle" title="${music.isEnabled() ? 'Quitar la música' : 'Poner la música'}">${music.isEnabled() ? '♪' : '♪̸'}</button>
      <span class="mc-mood">${music.isEnabled() ? MOODS[music.getMood()].name : 'Música apagada'}</span>
      <input class="mc-vol" type="range" min="0" max="1" step="0.05" value="${music.getVolume()}" aria-label="Volumen de la música" ${music.isEnabled() ? '' : 'disabled'}>`;
    box.querySelector('.mc-toggle')!.addEventListener('click', () => music.setEnabled(!music.isEnabled()));
    box.querySelector<HTMLInputElement>('.mc-vol')!.addEventListener('input', (e) => music.setVolume(Number((e.target as HTMLInputElement).value)));
  };
  music.onChange(render);
  render();
  // El primer clic o tecla en la página desbloquea el audio.
  const unlock = () => {
    music.unlock();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  document.addEventListener('visibilitychange', () => music.visibility(document.hidden));
}
