// Sonido de las estancias del palacio, sintetizado en el navegador: la chimenea
// y el murmullo de la cámara del consejo, el gentío y los pasos de la sala de
// audiencias, y el silencio con reloj del gabinete de cartas. Más los efectos:
// pluma al escribir, lacre que se rompe, papel, campanilla y puerta. Sigue al
// botón y al volumen de la música.
import { music } from './music';

export type Room = 'consejo' | 'audiencia' | 'cartas' | null;

class RoomSound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private room: Room = null;
  private timers: number[] = [];
  private beds: { g: GainNode; stop: () => void }[] = [];

  constructor() {
    music.onChange(() => this.volume());
  }

  private ensure(): AudioContext | null {
    if (!music.isEnabled()) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.destination);
      this.volume();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private volume() {
    if (!this.ctx) return;
    this.out.gain.setTargetAtTime(music.isEnabled() ? 0.55 * music.getVolume() : 0, this.ctx.currentTime, 0.2);
    if (!music.isEnabled()) this.set(null);
  }

  private noise(seconds = 2, brown = false) {
    const ctx = this.ctx!;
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
    return buf;
  }

  /** Un golpe corto de ruido filtrado (chasquido, paso, roce). */
  private burst(freq: number, q: number, gain: number, dur: number, type: BiquadFilterType = 'bandpass', when = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(Math.max(0.1, dur + 0.05));
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime + when;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  private tone(freq: number, gain: number, dur: number, type: OscillatorType = 'sine', when = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    const t = ctx.currentTime + when;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Un fondo continuo de ruido filtrado. */
  private bed(freq: number, q: number, gain: number, brown: boolean, wobble = 0) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(4, brown);
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(gain, ctx.currentTime, 0.8);
    src.connect(f).connect(g).connect(this.out);
    let lfo: OscillatorNode | null = null;
    if (wobble) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 0.15 + Math.random() * 0.1;
      const lg = ctx.createGain();
      lg.gain.value = gain * wobble;
      lfo.connect(lg).connect(g.gain);
      lfo.start();
    }
    src.start();
    this.beds.push({ g, stop: () => { try { src.stop(); lfo?.stop(); } catch { /* ya parado */ } } });
  }

  private every(minMs: number, maxMs: number, fn: () => void) {
    const go = () => {
      fn();
      this.timers.push(window.setTimeout(go, minMs + Math.random() * (maxMs - minMs)));
    };
    this.timers.push(window.setTimeout(go, Math.random() * maxMs));
  }

  set(room: Room) {
    if (room === this.room) return;
    this.room = room;
    for (const t of this.timers) window.clearTimeout(t);
    this.timers = [];
    const ctx = this.ctx;
    for (const b of this.beds) {
      if (ctx) b.g.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
      window.setTimeout(b.stop, 1500);
    }
    this.beds = [];
    if (!room || !this.ensure()) return;
    if (room === 'consejo') {
      // Chimenea: rumor grave y chasquidos de leña; alguna tos y un papel.
      this.bed(180, 0.7, 0.05, true, 0.4);
      this.every(120, 700, () => this.burst(2500 + Math.random() * 3000, 4, 0.05 + Math.random() * 0.07, 0.03 + Math.random() * 0.05));
      this.every(5000, 12000, () => this.burst(900, 1.5, 0.04, 0.35, 'lowpass'));
      this.every(9000, 20000, () => this.paper(0.6));
    } else if (room === 'audiencia') {
      // Gentío que murmura bajo las bóvedas, pasos y alguna campanilla lejana.
      this.bed(450, 0.9, 0.06, false, 0.5);
      this.bed(900, 1.2, 0.025, false, 0.6);
      this.every(1800, 5000, () => {
        const n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) this.burst(220, 2, 0.08, 0.08, 'lowpass', i * 0.42);
      });
      this.every(14000, 30000, () => this.bell(0.35));
    } else if (room === 'cartas') {
      // Gabinete: silencio, un reloj y la chimenea muy baja.
      this.bed(160, 0.7, 0.025, true, 0.3);
      this.every(1000, 1000, () => this.burst(3200, 9, 0.035, 0.02));
      this.every(300, 1400, () => this.burst(3000 + Math.random() * 2000, 4, 0.025, 0.03));
    }
  }

  /** Pluma sobre el papel (al escribir). */
  quill() {
    if (!this.ensure()) return;
    this.burst(5000 + Math.random() * 2500, 2.5, 0.035, 0.06, 'highpass');
  }

  /** Papel que se desdobla. */
  paper(v = 1) {
    if (!this.ensure()) return;
    for (let i = 0; i < 5; i++) this.burst(1800 + Math.random() * 2500, 0.8, 0.06 * v, 0.07 + Math.random() * 0.08, 'bandpass', i * 0.06);
  }

  /** Lacre que se rompe. */
  seal() {
    if (!this.ensure()) return;
    this.burst(1400, 3, 0.25, 0.05);
    this.burst(700, 2, 0.18, 0.09, 'bandpass', 0.03);
    this.burst(3000, 5, 0.08, 0.04, 'bandpass', 0.08);
  }

  /** Campanilla de palacio. */
  bell(v = 1) {
    if (!this.ensure()) return;
    for (const [f, g] of [[1318, 0.06], [1975, 0.03], [2637, 0.015]] as const) this.tone(f, g * v, 1.6, 'sine');
  }

  /** Puerta que se abre y pasos que se acercan (al cambiar de interlocutor). */
  door() {
    if (!this.ensure()) return;
    this.burst(140, 1.2, 0.12, 0.4, 'lowpass');
    for (let i = 0; i < 3; i++) this.burst(240, 2, 0.08, 0.08, 'lowpass', 0.5 + i * 0.38);
  }
}

export const roomSound = new RoomSound();
