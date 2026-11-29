// Sonido ambiente según la zona del mapa que se mira: olas en la costa y el
// mar, viento en las montañas y la nieve, pájaros en bosques y campos, y el
// murmullo de la gente (con alguna campana) cerca de las ciudades. Todo se
// sintetiza en el navegador; sigue al botón y al volumen de la música.
import { music } from './music';

export interface AmbientMix {
  sea: number;
  wind: number;
  birds: number;
  town: number;
}

class Ambient {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private layers: Record<keyof AmbientMix, GainNode> | null = null;
  private target: AmbientMix = { sea: 0, wind: 0, birds: 0, town: 0 };
  private timers: number[] = [];

  constructor() {
    const start = () => this.start();
    window.addEventListener('pointerdown', start, { once: true });
    music.onChange(() => this.applyVolume());
    document.addEventListener('visibilitychange', () => this.applyVolume());
  }

  private noise(ctx: AudioContext, seconds = 4, brown = false): AudioBufferSourceNode {
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    return src;
  }

  private start() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    const layer = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      return g;
    };
    this.layers = { sea: layer(), wind: layer(), birds: layer(), town: layer() };

    // Olas: ruido marrón con un filtro que sube y baja, como la resaca.
    const sea = this.noise(ctx, 6, true);
    const seaF = ctx.createBiquadFilter();
    seaF.type = 'lowpass';
    seaF.frequency.value = 500;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.12;
    const swellAmt = ctx.createGain();
    swellAmt.gain.value = 350;
    swell.connect(swellAmt).connect(seaF.frequency);
    const seaAmp = ctx.createGain();
    seaAmp.gain.value = 0.7;
    const ampLfo = ctx.createOscillator();
    ampLfo.frequency.value = 0.12;
    const ampAmt = ctx.createGain();
    ampAmt.gain.value = 0.3;
    ampLfo.connect(ampAmt).connect(seaAmp.gain);
    sea.connect(seaF).connect(seaAmp).connect(this.layers.sea);
    sea.start();
    swell.start();
    ampLfo.start();

    // Viento: ruido blanco por un paso banda que se mueve despacio.
    const wind = this.noise(ctx, 5);
    const windF = ctx.createBiquadFilter();
    windF.type = 'bandpass';
    windF.Q.value = 1.2;
    windF.frequency.value = 700;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.07;
    const gustAmt = ctx.createGain();
    gustAmt.gain.value = 400;
    gust.connect(gustAmt).connect(windF.frequency);
    const windAmp = ctx.createGain();
    windAmp.gain.value = 0.35;
    wind.connect(windF).connect(windAmp).connect(this.layers.wind);
    wind.start();
    gust.start();

    // Murmullo de la ciudad: ruido marrón suave filtrado.
    const town = this.noise(ctx, 5, true);
    const townF = ctx.createBiquadFilter();
    townF.type = 'bandpass';
    townF.frequency.value = 350;
    townF.Q.value = 0.7;
    const townAmp = ctx.createGain();
    townAmp.gain.value = 0.5;
    town.connect(townF).connect(townAmp).connect(this.layers.town);
    town.start();

    // Pájaros y campanas: notas sueltas de vez en cuando.
    this.timers.push(window.setInterval(() => this.chirp(), 700));
    this.timers.push(window.setInterval(() => this.bell(), 9000));
    this.timers.push(window.setInterval(() => this.glide(), 250));
    this.applyVolume();
  }

  private chirp() {
    const ctx = this.ctx;
    if (!ctx || !this.layers || this.target.birds < 0.05 || Math.random() > 0.55) return;
    const t = ctx.currentTime;
    const n = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n; k++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f0 = 2200 + Math.random() * 1800;
      const t0 = t + k * 0.12;
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.2 + Math.random() * 0.4), t0 + 0.08);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.06, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
      o.connect(g).connect(this.layers.birds);
      o.start(t0);
      o.stop(t0 + 0.12);
    }
  }

  private bell() {
    const ctx = this.ctx;
    if (!ctx || !this.layers || this.target.town < 0.15 || Math.random() > 0.5) return;
    const t = ctx.currentTime;
    for (const [f, a] of [[440, 0.12], [880, 0.05], [1320, 0.03]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f * (0.9 + Math.random() * 0.2);
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
      o.connect(g).connect(this.layers.town);
      o.start(t);
      o.stop(t + 3.1);
    }
  }

  /** Las capas se acercan poco a poco a la mezcla que toca. */
  private glide() {
    if (!this.ctx || !this.layers) return;
    const t = this.ctx.currentTime;
    for (const k of Object.keys(this.layers) as (keyof AmbientMix)[]) this.layers[k].gain.setTargetAtTime(this.target[k], t, 0.8);
  }

  private applyVolume() {
    if (!this.ctx) return;
    const on = music.isEnabled() && !document.hidden;
    this.master.gain.setTargetAtTime(on ? music.getVolume() * 0.35 : 0, this.ctx.currentTime, 0.3);
  }

  setMix(m: AmbientMix) {
    this.target = m;
  }
}

export const ambient = new Ambient();
