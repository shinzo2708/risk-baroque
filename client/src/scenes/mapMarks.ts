// Lo que deciden los reinos, en el mapa. De lejos, un icono animado sobre la
// provincia (con bocadillo al pasar el ratón). De cerca, una escena en pixel
// art: banquetes, ferias, torneos, obras, campamentos, peste, procesiones y
// gente caminando por las fronteras. Más de cerca aún, la gente de los pueblos
// comenta en bocadillos lo que pasa (y algún rumor). Solo se dibuja lo que se
// ve en pantalla.
import Phaser from 'phaser';
import { MAP_W, sceneDef, TILE_PX as T, type MapMark, type Gazette } from '@risk/shared';
import type { WorldModel } from '../world';

const ICON_ZOOM = 1.6; // por debajo: iconos; por encima: escenas
const TALK_ZOOM = 2.2; // desde aquí hablan los pueblos

const hex = (c: string | undefined, fb = 0x7a1f2b) => (c ? Phaser.Display.Color.HexStringToColor(c).color : fb);
const PEOPLE = [0x8a1f2b, 0x3a5f8a, 0x5d8a3a, 0xc9921e, 0x6d4c41, 0x7a4b8a, 0xd8c9a0];

export class MapMarks {
  private icons = new Map<number, Phaser.GameObjects.Container>();
  private scenes = new Map<number, Phaser.GameObjects.Container>();
  private talkers: Phaser.GameObjects.Container[] = [];
  private tip: HTMLDivElement;
  private timer = 0;
  private talkTimer = 0;
  private lastKey = '';
  private rumors: string[] = [];

  constructor(
    private scene: Phaser.Scene,
    private world: WorldModel,
    private fetchGazette: () => Promise<Gazette | null>,
  ) {
    this.tip = document.createElement('div');
    this.tip.className = 'mark-tip';
    this.tip.hidden = true;
    document.body.append(this.tip);
    scene.events.once('shutdown', () => this.tip.remove());
    void this.loadRumors();
  }

  private async loadRumors() {
    try {
      const g = await this.fetchGazette();
      this.rumors = (g?.articles ?? []).filter((a) => a.kind === 'rumor').flatMap((a) => a.body).map((r) => r.replace(/\s*\(Fuente:[^)]*\)\s*$/, ''));
    } catch {
      this.rumors = [];
    }
  }

  private anchor(province: number): { x: number; y: number } | null {
    const a = this.world.areas.get(province);
    if (!a || a.anchor < 0) return null;
    return { x: (a.anchor % MAP_W) * T + T / 2, y: Math.floor(a.anchor / MAP_W) * T + T / 2 };
  }

  /** Lo vuelve a montar todo (escenas nuevas, año nuevo…). */
  rebuild() {
    for (const c of [...this.icons.values(), ...this.scenes.values()]) c.destroy();
    this.icons.clear();
    this.scenes.clear();
    this.lastKey = '';
    void this.loadRumors();
  }

  /** Año nuevo: las escenas nuevas aparecen con un destello. */
  celebrate() {
    this.rebuild();
    this.scene.time.delayedCall(1500, () => {
      for (const m of this.world.marks) {
        const p = this.anchor(m.province);
        if (!p) continue;
        for (let k = 0; k < 10; k++) {
          const s = this.scene.add.rectangle(p.x, p.y, 3, 3, [0xfff1a8, 0xe0b040, 0xffffff][k % 3]).setDepth(14);
          const ang = (k / 10) * Math.PI * 2;
          this.scene.tweens.add({ targets: s, x: p.x + Math.cos(ang) * 30, y: p.y + Math.sin(ang) * 30, alpha: 0, duration: 900, delay: Math.random() * 400, onComplete: () => s.destroy() });
        }
      }
    });
  }

  update(delta: number) {
    this.timer -= delta;
    this.talkTimer -= delta;
    if (this.timer > 0) return;
    this.timer = 400;
    const cam = this.scene.cameras.main;
    const z = cam.zoom;
    const view = cam.worldView;
    const pad = 64;
    const inView = (p: { x: number; y: number }) => p.x > view.x - pad && p.x < view.right + pad && p.y > view.y - pad && p.y < view.bottom + pad;
    const near = z >= ICON_ZOOM;
    const key = `${near}|${Math.round(view.x / 64)}|${Math.round(view.y / 64)}|${Math.round(z * 4)}|${this.world.marks.length}`;
    if (key !== this.lastKey) {
      this.lastKey = key;
      // Iconos (de lejos) o escenas (de cerca), solo las que están en pantalla.
      for (const m of this.world.marks) {
        const p = this.anchor(m.province);
        const show = !!p && inView(p);
        const icon = this.icons.get(m.id);
        const sc = this.scenes.get(m.id);
        if (!near && show && !icon) this.icons.set(m.id, this.makeIcon(m, p!).setScale(Math.max(1, 1.5 / z)));
        if ((near || !show) && icon) {
          icon.destroy();
          this.icons.delete(m.id);
        }
        if (near && show && !sc && this.scenes.size < 14) this.scenes.set(m.id, this.makeScene(m, p!));
        if ((!near || !show) && sc) {
          sc.destroy();
          this.scenes.delete(m.id);
        }
      }
      for (const [id, c] of [...this.icons, ...this.scenes]) {
        if (!this.world.marks.some((m) => m.id === id)) {
          c.destroy();
          this.icons.delete(id);
          this.scenes.delete(id);
        }
      }
      // Los iconos mantienen su tamaño en pantalla.
      for (const c of this.icons.values()) c.setScale(Math.max(1, 1.5 / z));
    }
    // La gente de los pueblos comenta, rotando cada pocos segundos.
    if (z >= TALK_ZOOM) {
      if (this.talkTimer <= 0 || !this.talkers.length) {
        this.talkTimer = 6000;
        this.makeTalkers(view, inView);
      }
    } else if (this.talkers.length) {
      for (const t of this.talkers) t.destroy();
      this.talkers = [];
    }
  }

  // --- de lejos: icono ---

  private makeIcon(m: MapMark, p: { x: number; y: number }) {
    const def = sceneDef(m.scene);
    const color = hex(this.world.countries.get(m.country)?.color);
    const g = this.scene.add.graphics();
    g.fillStyle(0x2a1f16, 0.9).fillCircle(0, 0, 11);
    g.fillStyle(color, 1).fillCircle(0, 0, 9);
    g.fillStyle(0xefe4c8, 1).fillCircle(0, 0, 7);
    if (m.secret) g.lineStyle(2, 0x9fb3c8, 1).strokeCircle(0, 0, 12);
    const t = this.scene.add.text(0, 0, def?.icon ?? '•', { fontFamily: 'Segoe UI Emoji, Apple Color Emoji, sans-serif', fontSize: '11px' }).setOrigin(0.5);
    const c = this.scene.add.container(p.x + 14, p.y - 18, [g, t]).setDepth(9).setSize(24, 24);
    if (m.secret) c.setAlpha(0.75);
    this.scene.tweens.add({ targets: c, y: c.y - 3, duration: 900 + Math.random() * 400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    c.setInteractive(new Phaser.Geom.Circle(0, 0, 12), Phaser.Geom.Circle.Contains);
    c.on('pointerover', (ptr: Phaser.Input.Pointer) => this.showTip(m, ptr));
    c.on('pointerout', () => (this.tip.hidden = true));
    return c;
  }

  private showTip(m: MapMark, ptr: Phaser.Input.Pointer) {
    const def = sceneDef(m.scene);
    const country = this.world.countries.get(m.country)?.name ?? '';
    const prov = this.world.provinces.get(m.province)?.name ?? '';
    const ends = m.untilYear === null ? 'para siempre' : m.untilYear <= this.world.turn.year ? 'este año' : `hasta ${m.untilYear}`;
    this.tip.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = `${def?.icon ?? ''} ${def?.name ?? m.scene}`;
    const s = document.createElement('div');
    s.textContent = `${country} · ${prov} · ${ends}${m.secret ? ' · secreto' : ''}`;
    const l = document.createElement('i');
    l.textContent = `«${m.label}»`;
    this.tip.append(b, s, l);
    const ev = ptr.event as MouseEvent | undefined;
    this.tip.style.left = `${(ev?.clientX ?? 0) + 14}px`;
    this.tip.style.top = `${(ev?.clientY ?? 0) + 14}px`;
    this.tip.hidden = false;
  }

  // --- de cerca: escenas en pixel art ---

  private person(parent: Phaser.GameObjects.Container, x: number, y: number, color: number, bob = true) {
    const g = this.scene.add.graphics();
    g.fillStyle(0x2a1f16, 1).fillRect(-1.5, -5, 3, 6);
    g.fillStyle(color, 1).fillRect(-1, -3, 2, 3);
    g.fillStyle(0xe8c9a0, 1).fillRect(-1, -5, 2, 2);
    g.setPosition(x, y);
    parent.add(g);
    if (bob) this.scene.tweens.add({ targets: g, y: y - 1, duration: 300 + Math.random() * 300, yoyo: true, repeat: -1, delay: Math.random() * 500 });
    return g;
  }

  private walkers(parent: Phaser.GameObjects.Container, from: { x: number; y: number }, to: { x: number; y: number }, n: number, color: number) {
    for (let k = 0; k < n; k++) {
      const g = this.person(parent, from.x, from.y, k % 2 ? color : PEOPLE[k % PEOPLE.length], false);
      const dur = 4500 + Math.random() * 2500;
      this.scene.tweens.add({ targets: g, x: to.x + (Math.random() - 0.5) * 6, y: to.y + (Math.random() - 0.5) * 6, duration: dur, repeat: -1, delay: (k / n) * dur, onRepeat: () => g.setPosition(from.x, from.y) });
    }
  }

  private smoke(parent: Phaser.GameObjects.Container, x: number, y: number, color: number, n: number) {
    for (let k = 0; k < n; k++) {
      const c = this.scene.add.circle(x + (Math.random() - 0.5) * 8, y, 2 + Math.random() * 2, color, 0.7);
      parent.add(c);
      this.scene.tweens.add({ targets: c, y: y - 18 - Math.random() * 10, alpha: 0, scale: 2.2, duration: 1800 + Math.random() * 800, repeat: -1, delay: k * 350 });
    }
  }

  private makeScene(m: MapMark, p: { x: number; y: number }) {
    const c = this.scene.add.container(p.x + 6, p.y).setDepth(8).setScale(1.7);
    const g = this.scene.add.graphics();
    c.add(g);
    const color = hex(this.world.countries.get(m.country)?.color);
    const n = 3 + m.intensity * 2;
    const ox = 18, oy = 6; // al lado del pueblo, para no taparlo
    switch (m.scene) {
      case 'banquete': {
        g.fillStyle(0x5a3d22, 1).fillRect(ox - 12, oy, 24, 5);
        g.fillStyle(0xefe4c8, 1).fillRect(ox - 12, oy, 24, 2);
        for (let k = 0; k < 5; k++) g.fillStyle([0xc9921e, 0x8a1f2b, 0xd8dee2][k % 3], 1).fillRect(ox - 10 + k * 5, oy - 1, 2, 2);
        for (let k = 0; k < Math.min(n, 8); k++) this.person(c, ox - 11 + (k % 4) * 7, oy + (k < 4 ? -1 : 9), PEOPLE[k % PEOPLE.length]);
        this.fireworks(c, ox, oy - 26);
        break;
      }
      case 'fiesta':
      case 'feria': {
        for (let k = 0; k < 3; k++) {
          const tx = ox - 12 + k * 12;
          g.fillStyle(k % 2 ? color : 0xefe4c8, 1).fillTriangle(tx - 5, oy + 4, tx + 5, oy + 4, tx, oy - 6);
          g.fillStyle(0x2a1f16, 1).fillRect(tx - 5, oy + 4, 10, 1);
        }
        if (m.scene === 'fiesta') for (let k = 0; k < 8; k++) g.fillStyle(PEOPLE[k % PEOPLE.length], 1).fillTriangle(ox - 16 + k * 4, oy - 10, ox - 13 + k * 4, oy - 10, ox - 14.5 + k * 4, oy - 7);
        for (let k = 0; k < n; k++) {
          const pp = this.person(c, ox - 14 + Math.random() * 28, oy + 8 + Math.random() * 6, PEOPLE[k % PEOPLE.length], false);
          this.scene.tweens.add({ targets: pp, x: pp.x + (Math.random() - 0.5) * 16, duration: 2000 + Math.random() * 2000, yoyo: true, repeat: -1 });
        }
        if (m.scene === 'fiesta') this.fireworks(c, ox, oy - 24);
        break;
      }
      case 'torneo': {
        g.lineStyle(1, 0x5a3d22, 1).strokeRect(ox - 16, oy - 6, 32, 14);
        g.fillStyle(0x5a3d22, 1).fillRect(ox - 16, oy + 1, 32, 1);
        for (const [x0, col] of [[ox - 14, color], [ox + 14, 0x9b9b9b]] as const) {
          const k = this.scene.add.graphics();
          k.fillStyle(0x6d4c41, 1).fillRect(-3, -2, 6, 3);
          k.fillStyle(col, 1).fillRect(-1, -6, 2, 4);
          k.fillStyle(0xd8dee2, 1).fillRect(x0 < ox ? 1 : -7, -5, 6, 1);
          k.setPosition(x0, oy - 2);
          c.add(k);
          this.scene.tweens.add({ targets: k, x: x0 < ox ? ox - 2 : ox + 2, duration: 1400, yoyo: true, repeat: -1, ease: 'Quad.easeIn' });
        }
        for (let k = 0; k < 6; k++) this.person(c, ox - 14 + k * 6, oy + 12, PEOPLE[k % PEOPLE.length]);
        break;
      }
      case 'procesion':
      case 'desfile': {
        const pts = Array.from({ length: n }, (_, k) => k);
        for (const k of pts) {
          const pp = this.person(c, ox - 20 + k * 5, oy + 6, m.scene === 'desfile' ? color : k === 0 ? 0xefe4c8 : 0x4a3f35, false);
          this.scene.tweens.add({ targets: pp, x: pp.x + 26, duration: 5000, yoyo: true, repeat: -1 });
        }
        if (m.scene === 'procesion') g.fillStyle(0xe0b040, 1).fillRect(ox - 20, oy - 6, 1, 9).fillRect(ox - 22, oy - 4, 5, 1);
        else g.fillStyle(color, 1).fillRect(ox - 20, oy - 8, 6, 4);
        break;
      }
      case 'propaganda': {
        for (let k = 0; k < 3; k++) g.fillStyle(0xefe4c8, 1).fillRect(ox - 12 + k * 9, oy - 8, 6, 8).fillStyle(color, 1).fillRect(ox - 11 + k * 9, oy - 6, 4, 2);
        this.person(c, ox, oy + 6, color);
        for (let k = 0; k < 4; k++) this.person(c, ox - 10 + k * 7, oy + 13, PEOPLE[k]);
        break;
      }
      case 'leva':
      case 'refugiados': {
        for (let k = 0; k < 3 + m.intensity; k++) {
          const tx = ox - 14 + (k % 3) * 12, ty = oy - 2 + Math.floor(k / 3) * 10;
          g.fillStyle(m.scene === 'leva' ? 0xd8c9a0 : 0x9b8b70, 1).fillTriangle(tx - 5, ty + 4, tx + 5, ty + 4, tx, ty - 4);
          g.fillStyle(0x2a1f16, 1).fillRect(tx - 1, ty + 1, 2, 3);
        }
        if (m.scene === 'leva') {
          g.fillStyle(0x2a1f16, 1).fillRect(ox + 16, oy - 14, 1, 14);
          g.fillStyle(color, 1).fillRect(ox + 17, oy - 14, 6, 4);
          for (let k = 0; k < n; k++) {
            const pp = this.person(c, ox - 16 + (k % 6) * 5, oy + 16 + Math.floor(k / 6) * 5, color, false);
            this.scene.tweens.add({ targets: pp, x: pp.x + 3, duration: 400, yoyo: true, repeat: -1, delay: k * 60 });
          }
        } else {
          this.smoke(c, ox - 10, oy - 4, 0x9b9b9b, 3);
          for (let k = 0; k < n; k++) this.person(c, ox - 14 + Math.random() * 28, oy + 10 + Math.random() * 6, 0x6d6255);
        }
        break;
      }
      case 'saqueo':
        this.smoke(c, ox - 6, oy, 0x3a3a3a, 6);
        this.smoke(c, ox + 8, oy + 4, 0xc8502e, 3);
        break;
      case 'peste': {
        this.smoke(c, ox - 4, oy + 2, 0x5d7a3a, 5);
        for (let k = 0; k < 3; k++) g.fillStyle(0x2a1f16, 1).fillRect(ox - 12 + k * 10, oy + 6, 1, 6).fillRect(ox - 14 + k * 10, oy + 8, 5, 1);
        break;
      }
      case 'hambruna': {
        for (let k = 0; k < 6; k++) g.fillStyle(k % 2 ? 0xb89a60 : 0x9c7e48, 1).fillRect(ox - 14 + k * 5, oy, 4, 8);
        for (let k = 0; k < 3; k++) this.person(c, ox - 10 + k * 10, oy + 14, 0x6d6255);
        break;
      }
      case 'obras':
      case 'monumento': {
        if (m.scene === 'monumento') {
          g.fillStyle(0x2a1f16, 1).fillRect(ox - 13, oy - 13, 26, 18);
          g.fillStyle(0xefe4c8, 1).fillRect(ox - 12, oy - 9, 24, 13).fillTriangle(ox - 14, oy - 9, ox + 14, oy - 9, ox, oy - 18);
          for (let k = 0; k < 5; k++) g.fillStyle(0xb8a888, 1).fillRect(ox - 10 + k * 5, oy - 8, 2, 12);
        } else {
          g.fillStyle(0xd8c9a0, 1).fillRect(ox - 10, oy - 6, 16, 12);
          g.lineStyle(1, 0x8a6440, 1);
          for (let k = 0; k < 4; k++) g.lineBetween(ox - 12 + k * 6, oy - 10, ox - 12 + k * 6, oy + 6);
          g.lineBetween(ox - 12, oy - 4, ox + 8, oy - 4).lineBetween(ox - 12, oy + 2, ox + 8, oy + 2);
          // Grúa que gira.
          const crane = this.scene.add.graphics();
          crane.fillStyle(0x6d4c41, 1).fillRect(0, -1, 14, 1).fillRect(12, 0, 1, 6);
          crane.setPosition(ox + 10, oy - 12);
          c.add(crane);
          g.fillStyle(0x6d4c41, 1).fillRect(ox + 10, oy - 12, 1, 18);
          this.scene.tweens.add({ targets: crane, angle: -25, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
          for (let k = 0; k < 3; k++) this.person(c, ox - 8 + k * 6, oy + 9, 0x8a6440);
        }
        break;
      }
      case 'inmigracion':
      case 'emigracion':
      case 'mercado': {
        // Gente o carros por el camino hacia (o desde) el reino vecino.
        const other = this.neighborToward(m);
        const to = other ?? { x: p.x + 60, y: p.y + 30 };
        const a = m.scene === 'emigracion' ? { x: 0, y: 0 } : { x: to.x - p.x, y: to.y - p.y };
        const b = m.scene === 'emigracion' ? { x: to.x - p.x, y: to.y - p.y } : { x: 0, y: 0 };
        if (m.scene === 'mercado') {
          for (let k = 0; k < 2 + m.intensity; k++) {
            const cart = this.scene.add.graphics();
            cart.fillStyle(0x2a1f16, 1).fillRect(-5, -3, 10, 5);
            cart.fillStyle(0xd8c9a0, 1).fillRect(-4, -5, 8, 3);
            cart.setPosition(a.x, a.y);
            c.add(cart);
            const dur = 7000;
            this.scene.tweens.add({ targets: cart, x: b.x, y: b.y, duration: dur, yoyo: true, repeat: -1, delay: k * (dur / 3) });
          }
        } else this.walkers(c, a, b, n + 2, color);
        // Casas nuevas en el pueblo que recibe gente.
        if (m.scene === 'inmigracion') for (let k = 0; k < m.intensity + 1; k++) g.fillStyle(0x2a1f16, 1).fillRect(ox - 10 + k * 7, oy + 10, 6, 5).fillStyle(0xa0412d, 1).fillRect(ox - 9 + k * 7, oy + 10, 4, 2);
        break;
      }
      case 'expedicion': {
        const ship = this.scene.add.graphics();
        ship.fillStyle(0x6d4c41, 1).fillRect(-6, 0, 12, 3);
        ship.fillStyle(0xefe4c8, 1).fillTriangle(-1, -9, -1, 0, 5, -2);
        ship.setPosition(ox, oy);
        c.add(ship);
        this.scene.tweens.add({ targets: ship, x: ox + 30, y: oy - 10, duration: 6000, yoyo: true, repeat: -1 });
        break;
      }
      case 'espionaje':
      case 'conspiracion': {
        for (let k = 0; k < 2 + m.intensity; k++) {
          const pp = this.person(c, ox - 8 + k * 6, oy + 4, 0x1e1a26, false);
          pp.setAlpha(0.7);
          this.scene.tweens.add({ targets: pp, x: pp.x + (Math.random() - 0.5) * 12, alpha: 0.25, duration: 1600, yoyo: true, repeat: -1, delay: k * 300 });
        }
        if (m.scene === 'conspiracion') g.fillStyle(0xd8dee2, 1).fillRect(ox + 10, oy - 8, 1, 7).fillRect(ox + 8, oy - 3, 5, 1);
        break;
      }
    }
    return c;
  }

  /** Centro de una provincia vecina del otro reino (o de cualquier reino) para las migraciones. */
  private neighborToward(m: MapMark): { x: number; y: number } | null {
    const adj = this.world.graph.adj.get(m.province);
    if (!adj) return null;
    let best: number | null = null;
    for (const q of adj.keys()) {
      const o = this.world.provinces.get(q)?.countryId ?? null;
      if (o === null || o === m.country) continue;
      if (m.realm !== undefined && o !== m.realm) continue;
      best = q;
      break;
    }
    if (best === null) for (const q of adj.keys()) if ((this.world.provinces.get(q)?.countryId ?? null) !== m.country) best = q;
    return best === null ? null : this.anchor(best);
  }

  private fireworks(parent: Phaser.GameObjects.Container, x: number, y: number) {
    const burst = () => {
      if (!parent.active) return;
      const col = [0xfff1a8, 0xe0b040, 0xc8502e, 0x9fd0ff][Math.floor(Math.random() * 4)];
      const bx = x + (Math.random() - 0.5) * 20;
      for (let k = 0; k < 8; k++) {
        const s = this.scene.add.rectangle(bx, y, 2, 2, col);
        parent.add(s);
        const ang = (k / 8) * Math.PI * 2;
        this.scene.tweens.add({ targets: s, x: bx + Math.cos(ang) * 8, y: y + Math.sin(ang) * 8, alpha: 0, duration: 700, onComplete: () => s.destroy() });
      }
    };
    const ev = this.scene.time.addEvent({ delay: 1100, loop: true, callback: burst });
    parent.once('destroy', () => ev.remove());
  }

  // --- la gente habla ---

  private makeTalkers(view: Phaser.Geom.Rectangle, inView: (p: { x: number; y: number }) => boolean) {
    for (const t of this.talkers) t.destroy();
    this.talkers = [];
    const w = this.world;
    const cands = [...w.provinces.values()].filter((p) => p.countryId !== null).map((p) => ({ p, at: this.anchor(p.id) })).filter((x) => x.at && inView(x.at));
    // Como mucho cinco bocadillos a la vez, de provincias distintas.
    for (const { p, at } of cands.sort(() => Math.random() - 0.5).slice(0, 5)) {
      const line = this.saying(p.id);
      if (!line) continue;
      const c = this.scene.add.container(at!.x - 16, at!.y + 10).setDepth(12);
      this.person(c, 0, 0, PEOPLE[p.id % PEOPLE.length]);
      const txt = this.scene.add.text(0, -10, line, { fontFamily: 'Georgia, serif', fontSize: '7px', color: '#2a1a0e', wordWrap: { width: 90 }, align: 'center' }).setOrigin(0.5, 1).setResolution(3);
      const bw = txt.width + 8, bh = txt.height + 5;
      const bg = this.scene.add.graphics();
      bg.fillStyle(0xf3e6c4, 0.95).fillRoundedRect(-bw / 2, -10 - bh, bw, bh, 3).lineStyle(1, 0x5a3d22, 1).strokeRoundedRect(-bw / 2, -10 - bh, bw, bh, 3);
      bg.fillStyle(0xf3e6c4, 0.95).fillTriangle(-3, -10, 3, -10, 0, -6);
      c.add([bg, txt]);
      c.setAlpha(0);
      this.scene.tweens.add({ targets: c, alpha: 1, duration: 400, delay: Math.random() * 1500 });
      this.talkers.push(c);
    }
    void view;
  }

  /** Lo que dice la gente de una provincia: lo que pasa allí, su reino, y algún rumor. */
  private saying(pid: number): string | null {
    const w = this.world;
    const p = w.provinces.get(pid)!;
    const c = p.countryId !== null ? w.countries.get(p.countryId) : undefined;
    if (!c) return null;
    const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
    const here = w.marks.filter((m) => m.province === pid && !m.secret);
    const kingdom = w.marks.filter((m) => m.country === c.id && !m.secret);
    const king = c.ruler ? `${c.ruler.title.toLowerCase()} ${c.ruler.name}` : 'el rey';
    const lines: string[] = [];
    for (const m of here) {
      const k = m.scene;
      if (k === 'banquete') lines.push('¡Qué banquete! Dicen que había cisnes asados.', `${king} sí que sabe dar de comer.`);
      if (k === 'fiesta') lines.push('¡Música y vino hasta el alba!', 'Hacía años que no se bailaba así.');
      if (k === 'feria') lines.push('Traen telas de muy lejos.', '¿Has visto lo que cuesta la pimienta?');
      if (k === 'torneo') lines.push('Mi apuesta va por el caballero del rey.', '¡Qué golpe! Se le ha partido la lanza.');
      if (k === 'procesion') lines.push('Que Dios nos ampare.', 'El obispo lleva las reliquias.');
      if (k === 'leva') lines.push('Se han llevado a mi hijo a la leva…', 'Huele a guerra.');
      if (k === 'desfile') lines.push('¡Qué bien marchan!', 'Mucho uniforme y poco pan.');
      if (k === 'obras') lines.push('Las obras no acaban nunca.', 'Por fin dan trabajo a los canteros.');
      if (k === 'monumento') lines.push('Mis nietos la verán todavía en pie.', '¡Qué cosa más alta!');
      if (k === 'inmigracion') lines.push('No paran de llegar forasteros.', 'Los nuevos trabajan duro, eso sí.');
      if (k === 'emigracion') lines.push('Mi primo se ha ido al otro reino.', 'Cada vez somos menos en el pueblo.');
      if (k === 'refugiados') lines.push('Vienen huyendo de la guerra, pobres.', 'No hay sitio para tantos.');
      if (k === 'peste') lines.push('Cierra la puerta, que viene la peste.', 'Ya van tres en la calle de abajo…');
      if (k === 'hambruna') lines.push('No queda grano en el granero.', 'Pan… solo pido pan.');
      if (k === 'mercado') lines.push('Las caravanas traen buen género.', 'Con el comercio llega el oro.');
      if (k === 'saqueo') lines.push('¡Lo han quemado todo!', 'Malditos soldados…');
      if (k === 'expedicion') lines.push('Dicen que han visto tierras nuevas.', '¿Volverán los marineros?');
    }
    if (!lines.length && kingdom.length) lines.push(`Dicen que en la capital hay ${sceneDef(pick(kingdom).scene)?.name.toLowerCase() ?? 'novedades'}.`);
    const h = p.happiness;
    lines.push(h >= 70 ? `¡Larga vida a ${king}!` : h >= 45 ? 'Ni bien ni mal, como siempre.' : h >= 25 ? 'Los impuestos nos ahogan.' : '¡Abajo los recaudadores!');
    if (c.laws?.tax === 'altos') lines.push('Otra vez ha subido el diezmo…');
    if (c.laws?.levy === 'leva') lines.push('Con la leva forzosa no quedan mozos.');
    // A veces, un rumor (unos ciertos y otros no).
    if (this.rumors.length && Math.random() < 0.3) lines.push(`Se dice que… ${pick(this.rumors).slice(0, 90)}`);
    return pick(lines);
  }
}
