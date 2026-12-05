// Lo que deciden los reinos, en el mapa. De lejos, un icono animado sobre la
// provincia (con bocadillo al pasar el ratón). De cerca, una escena en pixel
// art: banquetes, ferias, torneos, obras, campamentos, peste, procesiones y
// gente caminando por las fronteras. Más de cerca aún, la gente de los pueblos
// comenta en bocadillos lo que pasa (y algún rumor). Solo se dibuja lo que se
// ve en pantalla.
import Phaser from 'phaser';
import { MAP_W, sceneDef, TILE_PX as T, type MapMark, type Gazette } from '@risk/shared';
import type { WorldModel } from '../world';
import { DETAIL_ZOOM } from './mapDetail';
import { agentTextures, iconTexture, SCENE_H, SCENE_W, sceneTexture } from './markArt';

const ICON_ZOOM = DETAIL_ZOOM; // por debajo: iconos; por encima: escenas (con la capa de detalle)
/** Píxeles de detalle por píxel del mapa (como la capa de detalle). */
const D = 3;
const TALK_ZOOM = 2.2; // desde aquí hablan los pueblos


/** Escala de los iconos: la del mapa, pero sin bajar de unos 13 px en pantalla. */
const iconScale = (z: number) => Math.min(2, Math.max(1, 0.85 / z));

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
        if (!near && show && !icon) this.icons.set(m.id, this.makeIcon(m, p!).setScale(iconScale(z)));
        if ((near || !show) && icon) {
          icon.destroy();
          this.icons.delete(m.id);
        }
        if (near && show && !sc && this.scenes.size < 18) this.scenes.set(m.id, this.makeScene(m, p!));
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
      // De muy lejos los iconos no encogen del todo (como mucho, el doble).
      for (const c of this.icons.values()) c.setScale(iconScale(z));
      for (const t of this.talkers) t.setScale(Math.min(1, 2.4 / z));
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

  // --- de lejos: icono (pixel art 16×16, como los pueblos) ---

  /** Hueco de cada escena alrededor de su pueblo (varias en la misma provincia no se pisan). */
  private slot(m: MapMark): number {
    return this.world.marks.filter((x) => x.province === m.province).findIndex((x) => x.id === m.id);
  }

  private makeIcon(m: MapMark, p: { x: number; y: number }) {
    const color = this.world.countries.get(m.country)?.color ?? '#7a1f2b';
    const key = iconTexture(this.scene, m.scene, color, !!m.secret);
    const k = this.slot(m);
    // A la derecha del pueblo, en fila si hay varias.
    const img = this.scene.add.image(0, 0, key).setOrigin(0.5, 1);
    const c = this.scene.add.container(p.x + 12 + k * 15, p.y - 2, [img]).setDepth(6).setSize(16, 16);
    if (m.secret) c.setAlpha(0.8);
    this.scene.tweens.add({ targets: img, y: -1, duration: 900 + Math.random() * 400, yoyo: true, repeat: -1, ease: 'Stepped', easeParams: [2] });
    c.setInteractive(new Phaser.Geom.Rectangle(-8, -16, 16, 16), Phaser.Geom.Rectangle.Contains);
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

  // --- de cerca: escenas a la resolución de la capa de detalle ---

  /** Un personaje o una cosa que se mueve (dos fotogramas), en coordenadas de detalle dentro de la escena. */
  private agent(c: Phaser.GameObjects.Container, base: string, x: number, y: number, flip = false) {
    const img = this.scene.add.image(x / D, y / D, `${base}-0`).setOrigin(0.5, 1).setScale(1 / D).setFlipX(flip);
    c.add(img);
    let f = 0;
    const ev = this.scene.time.addEvent({ delay: 260 + Math.random() * 120, loop: true, callback: () => img.active && img.setTexture(`${base}-${(f = 1 - f)}`) });
    img.once('destroy', () => ev.remove());
    return img;
  }

  private person(c: Phaser.GameObjects.Container, x: number, y: number, k: number) {
    return this.agent(c, `mk-p-${k % 6}`, x, y, k % 2 === 1);
  }

  /** Va y viene (en píxeles de detalle). */
  private pace(img: Phaser.GameObjects.Image, dx: number, ms: number) {
    this.scene.tweens.add({ targets: img, x: img.x + dx / D, duration: ms, yoyo: true, repeat: -1, ease: 'Linear', onYoyo: () => img.setFlipX(!img.flipX), onRepeat: () => img.setFlipX(!img.flipX) });
  }

  private puff(c: Phaser.GameObjects.Container, key: string, x: number, y: number, n: number) {
    for (let k = 0; k < n; k++) {
      const s = this.scene.add.image(x / D, y / D, key).setScale(1 / D).setAlpha(0.8);
      c.add(s);
      this.scene.tweens.add({ targets: s, y: (y - 14 - Math.random() * 8) / D, x: (x + (Math.random() - 0.5) * 8) / D, alpha: 0, duration: 1800 + Math.random() * 600, repeat: -1, delay: k * 450 });
    }
  }

  private makeScene(m: MapMark, p: { x: number; y: number }) {
    agentTextures(this.scene);
    const color = this.world.countries.get(m.country)?.color ?? '#7a1f2b';
    const k = this.slot(m);
    // Alrededor del pueblo, sin taparlo: derecha, izquierda, abajo, arriba… (píxeles del mapa).
    const w = SCENE_W / D, h = SCENE_H / D;
    const spots = [
      [p.x + 13, p.y - h + 4],
      [p.x - 13 - w, p.y - h + 4],
      [p.x - w / 2, p.y + 16],
      [p.x - w / 2, p.y - 13 - h],
      [p.x + 13, p.y + 10],
      [p.x - 13 - w, p.y + 10],
    ];
    const [x0, y0] = spots[k % spots.length];
    const c = this.scene.add.container(Math.round(x0), Math.round(y0)).setDepth(4.5);
    c.add(this.scene.add.image(0, 0, sceneTexture(this.scene, m.scene, color)).setOrigin(0).setScale(1 / D));
    const n = 2 + m.intensity * 2;
    switch (m.scene) {
      case 'banquete':
        for (let i = 0; i < Math.min(n, 7); i++) this.person(c, 12 + i * 5, 18, i);
        for (let i = 0; i < Math.min(n, 6); i++) this.person(c, 14 + i * 5, 31, i + 3);
        this.fireworks(c, 27, 2);
        break;
      case 'fiesta':
        this.agent(c, 'mk-fire', 27, 29);
        for (let i = 0; i < n; i++) this.pace(this.person(c, 14 + ((i * 7) % 26), 26 + (i % 3) * 3, i), i % 2 ? 10 : -10, 1400 + i * 200);
        this.fireworks(c, 27, 6);
        break;
      case 'feria':
      case 'mercado':
        for (let i = 0; i < n; i++) this.pace(this.person(c, 6 + ((i * 11) % 42), 24 + (i % 3) * 3, i), (i % 2 ? 1 : -1) * (8 + (i % 3) * 4), 2200 + i * 300);
        if (m.scene === 'mercado') this.pace(this.agent(c, 'mk-cart', 40, 34, true), -30, 6000);
        break;
      case 'torneo': {
        const a = this.agent(c, 'mk-knight', 8, 21);
        const b = this.agent(c, 'mk-knight', 46, 21, true);
        this.scene.tweens.add({ targets: a, x: 22 / D, duration: 1300, yoyo: true, repeat: -1, ease: 'Quad.easeIn' });
        this.scene.tweens.add({ targets: b, x: 32 / D, duration: 1300, yoyo: true, repeat: -1, ease: 'Quad.easeIn' });
        for (let i = 0; i < 6; i++) this.person(c, 18 + i * 4, 12, i);
        for (let i = 0; i < 6; i++) this.person(c, 6 + i * 8, 33, i + 2);
        // Banderines de los reinos invitados a lo largo de la valla, ondeando.
        (m.guests ?? []).slice(0, 7).forEach((g, i) => {
          const col = Phaser.Display.Color.HexStringToColor(this.world.countries.get(g)?.color ?? '#9b9b9b').color;
          // A los lados de la tribuna: pares a la izquierda, impares a la derecha.
          const x = i % 2 ? 50 - ((i - 1) / 2) * 4 : 1 + (i / 2) * 4;
          c.add(this.scene.add.rectangle(x / D, 4 / D, 1 / D, 14 / D, 0x4a3a2a).setOrigin(0, 0));
          const f = this.scene.add.rectangle((x + 1) / D, 4 / D, 4 / D, 3 / D, col).setOrigin(0, 0);
          c.add(f);
          this.scene.tweens.add({ targets: f, scaleX: 0.7, duration: 500 + i * 70, yoyo: true, repeat: -1, ease: 'Stepped', easeParams: [2] });
        });
        break;
      }
      case 'procesion':
      case 'desfile':
        for (let i = 0; i < n + 2; i++) this.pace(this.agent(c, m.scene === 'desfile' ? 'mk-soldier' : i === 0 ? 'mk-p-5' : 'mk-monk', 8 + i * 5, m.scene === 'desfile' ? 27 : 26), 10, 3000);
        break;
      case 'propaganda':
        this.person(c, 39, 18, 5);
        for (let i = 0; i < n; i++) this.person(c, 28 + i * 4, 31, i);
        break;
      case 'leva':
        for (let i = 0; i < n + 2; i++) {
          const a = this.agent(c, 'mk-soldier', 6 + (i % 7) * 5, 33 - Math.floor(i / 7) * 2);
          if (i % 3 === 0) this.pace(a, 6, 900);
        }
        break;
      case 'saqueo':
        this.agent(c, 'mk-fire', 11, 18);
        this.agent(c, 'mk-fire', 41, 20);
        this.puff(c, 'mk-smoke', 12, 12, 4);
        this.puff(c, 'mk-smoke', 42, 14, 3);
        for (let i = 0; i < 3; i++) this.pace(this.agent(c, 'mk-soldier', 20 + i * 6, 33), 12, 1200 + i * 200);
        break;
      case 'obras':
        for (let i = 0; i < 4; i++) this.pace(this.person(c, 10 + i * 6, 34, i + 1), i % 2 ? 6 : -6, 1600);
        break;
      case 'monumento':
        for (let i = 0; i < 3; i++) this.person(c, 16 + i * 10, 35, i);
        break;
      case 'inmigracion':
      case 'emigracion': {
        // Gente con hatillo por el camino hacia (o desde) el reino vecino.
        const other = this.neighborToward(m);
        const far = other ? { x: (other.x - c.x) * D, y: (other.y - c.y) * D } : { x: 140, y: 60 };
        const home = { x: 27, y: 30 };
        for (let i = 0; i < n; i++) {
          const from = m.scene === 'inmigracion' ? far : home;
          const to = m.scene === 'inmigracion' ? home : far;
          const a = this.agent(c, 'mk-bundle', from.x, from.y, to.x < from.x);
          const dur = 6000 + Math.random() * 2500;
          this.scene.tweens.add({ targets: a, x: to.x / D, y: to.y / D, duration: dur, repeat: -1, delay: (i / n) * dur });
        }
        break;
      }
      case 'refugiados':
        this.agent(c, 'mk-fire', 28, 29);
        this.puff(c, 'mk-smoke', 28, 24, 3);
        for (let i = 0; i < n; i++) this.agent(c, 'mk-monk', 8 + ((i * 9) % 40), 33 + (i % 2));
        break;
      case 'peste':
        this.puff(c, 'mk-miasma', 16, 16, 5);
        this.pace(this.agent(c, 'mk-hood', 30, 30), -12, 3000);
        break;
      case 'hambruna':
        for (let i = 0; i < 3; i++) this.agent(c, 'mk-monk', 10 + i * 9, 33);
        break;
      case 'expedicion':
        for (let i = 0; i < 3; i++) this.pace(this.person(c, 4 + i * 5, 21, i), 6, 1500);
        break;
      case 'espionaje':
      case 'conspiracion':
        for (let i = 0; i < 1 + m.intensity; i++) {
          const a = this.agent(c, 'mk-hood', 18 + i * 7, 30);
          a.setAlpha(0.75);
          if (m.scene === 'espionaje') this.pace(a, i % 2 ? 12 : -12, 2400);
        }
        break;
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

  /** Fuegos artificiales en píxeles (a la escala de la capa de detalle). */
  private fireworks(parent: Phaser.GameObjects.Container, x: number, y: number) {
    const burst = () => {
      if (!parent.active) return;
      const col = [0xfff1a8, 0xe3c766, 0xc8574a, 0x9fd0ff][Math.floor(Math.random() * 4)];
      const bx = x + (Math.random() - 0.5) * 30;
      for (let k = 0; k < 8; k++) {
        const s = this.scene.add.image(bx / D, y / D, 'mk-spark').setScale(1 / D).setTint(col);
        parent.add(s);
        const ang = (k / 8) * Math.PI * 2;
        this.scene.tweens.add({ targets: s, x: (bx + Math.round(Math.cos(ang) * 6)) / D, y: (y + Math.round(Math.sin(ang) * 6)) / D, alpha: 0, duration: 700, onComplete: () => s.destroy() });
      }
    };
    const ev = this.scene.time.addEvent({ delay: 1300, loop: true, callback: burst });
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
      const c = this.scene.add.container(at!.x - 16, at!.y + 10).setDepth(12).setScale(Math.min(1, 2.4 / this.scene.cameras.main.zoom));
      this.person(c, 0, 0, p.id);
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
      if (k === 'procesion') lines.push('Que los cielos nos amparen.', 'Los sacerdotes sacan las reliquias.');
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
