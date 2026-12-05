// Efectos del mapa: batallas animadas, clima (lluvia, nieve), tinte de la
// estación, líneas de guerras y pactos para el Máster e iconos de bienes.
import Phaser from 'phaser';
import { GOODS, MAP_CELLS, MAP_H, MAP_W, relationKey, seasonOf, TILE_PX as T, type TurnSummary } from '@risk/shared';
import type { WorldModel } from '../world';

const hex = (c: string | undefined, fb = 0xffffff) => (c ? Phaser.Display.Color.HexStringToColor(c).color : fb);

/** Batalla: los dos estandartes cargan, chocan entre polvo y chispas y el vencido cae. */
export function animateBattles(scene: Phaser.Scene, world: WorldModel, s: TurnSummary) {
  s.battles.forEach((b, i) => {
    const area = world.areas.get(b.province);
    if (!area) return;
    const cx = (area.anchor % MAP_W) * T + T / 2, cy = Math.floor(area.anchor / MAP_W) * T + T / 2;
    const delay = 300 + i * 1300;
    const banner = (color: number, flip: boolean) => {
      const g = scene.add.graphics();
      g.fillStyle(0x2a1f16, 1).fillRect(0, -26, 3, 32);
      g.fillStyle(0x2a1f16, 1).fillRect(flip ? -20 : 2, -26, 21, 14);
      g.fillStyle(color, 1).fillRect(flip ? -19 : 3, -25, 19, 12);
      g.fillStyle(0xffffff, 0.35).fillRect(flip ? -19 : 3, -25, 19, 2);
      // Tres soldaditos al pie del estandarte.
      for (let k = 0; k < 3; k++) {
        const sx = (flip ? 4 : -10) + k * 5;
        g.fillStyle(0x2a1f16, 1).fillRect(sx, 0, 4, 7);
        g.fillStyle(color, 1).fillRect(sx + 1, 1, 2, 3);
        g.fillStyle(0xd8dee2, 1).fillRect(sx + (flip ? -2 : 4), -3, 1, 6);
      }
      return g;
    };
    const atk = world.countries.get(b.attacker);
    const def = b.defender !== null ? world.countries.get(b.defender) : undefined;
    const a = banner(hex(atk?.color, 0x8a1f2b), false).setPosition(cx - 70, cy).setDepth(13).setAlpha(0);
    const d = banner(hex(def?.color, 0x9b9b9b), true).setPosition(cx + 70, cy).setDepth(13).setAlpha(0);
    const winnerIsAtk = b.winner === b.attacker;
    scene.tweens.add({ targets: [a, d], alpha: 1, duration: 250, delay });
    scene.tweens.add({ targets: a, x: cx - 12, duration: 700, delay: delay + 250, ease: 'Quad.easeIn' });
    scene.tweens.add({ targets: d, x: cx + 12, duration: 700, delay: delay + 250, ease: 'Quad.easeIn' });
    // Choque: polvo y chispas.
    scene.time.delayedCall(delay + 950, () => {
      scene.cameras.main.shake(180, 0.002);
      for (let k = 0; k < 14; k++) {
        const p = scene.add.graphics().setDepth(14);
        const dust = k < 9;
        if (dust) p.fillStyle(0xd8c9a0, 0.9).fillCircle(0, 0, 5);
        else p.fillStyle(0xffe07a, 1).fillRect(-1, -1, 3, 3);
        p.setPosition(cx + (Math.random() - 0.5) * 16, cy - 4 + (Math.random() - 0.5) * 10);
        const ang = Math.random() * Math.PI * 2, dist = dust ? 14 + Math.random() * 18 : 20 + Math.random() * 26;
        scene.tweens.add({
          targets: p,
          x: p.x + Math.cos(ang) * dist,
          y: p.y + Math.sin(ang) * dist - (dust ? 6 : 12),
          scale: dust ? 2.2 : 0.6,
          alpha: 0,
          duration: dust ? 1100 : 600,
          ease: 'Quad.easeOut',
          onComplete: () => p.destroy(),
        });
      }
      // Espadas cruzadas encima.
      const sw = scene.add.graphics().setDepth(15);
      for (const dir of [1, -1]) {
        for (let k = -10; k <= 10; k += 2) sw.fillStyle(k > 5 ? 0x6d4c41 : 0xe8eef2, 1).fillRect(dir * k - 1, k - 1, 3, 3);
        sw.fillStyle(0xc9921e, 1).fillRect(dir * 5 - 4, 3, 9, 3);
      }
      sw.setPosition(cx, cy - 26).setScale(0.3);
      scene.tweens.add({ targets: sw, scale: 1.3, duration: 300, ease: 'Back.easeOut', hold: 900, yoyo: true, onComplete: () => sw.destroy() });
    });
    // El vencido cae; el vencedor alza su estandarte.
    scene.time.delayedCall(delay + 2000, () => {
      const loser = winnerIsAtk ? d : a, winner = winnerIsAtk ? a : d;
      scene.tweens.add({ targets: loser, angle: winnerIsAtk ? 80 : -80, alpha: 0, y: cy + 6, duration: 700, ease: 'Quad.easeIn', onComplete: () => loser.destroy() });
      scene.tweens.add({ targets: winner, y: cy - 10, duration: 250, yoyo: true, repeat: 2, ease: 'Sine.easeOut' });
      scene.tweens.add({ targets: winner, alpha: 0, duration: 600, delay: 1800, onComplete: () => winner.destroy() });
    });
  });
}

/** Lluvia y nieve donde el clima del año es malo, sobre la vista de la cámara. */
export class WeatherFx {
  private g: Phaser.GameObjects.Graphics;
  private season: Phaser.GameObjects.Rectangle;
  private ps: { x: number; y: number; v: number; kind: 0 | 1 }[] = [];

  /** Color del clima sobre las tierras de cada reino (nieve, sequía, cosecha). */
  private land: Phaser.GameObjects.Graphics;
  private landKey = '';
  private flash = 0;

  constructor(private scene: Phaser.Scene, private world: WorldModel) {
    this.g = scene.add.graphics().setDepth(9.5);
    this.land = scene.add.graphics().setDepth(0.46);
    // Tinte suave de la estación (según el calendario).
    const tint = { primavera: [0x9fd27a, 0.04], verano: [0xffd27a, 0.05], otono: [0xd8823a, 0.07], invierno: [0xdfe8f5, 0.12] }[seasonOf(new Date())] as [number, number];
    this.season = scene.add.rectangle(0, 0, MAP_W * T, MAP_H * T, tint[0], tint[1]).setOrigin(0).setDepth(0.45);
  }

  destroy() {
    this.g.destroy();
    this.season.destroy();
    this.land.destroy();
  }

  /** Pinta (una vez por año o cambio de fronteras) el tinte del clima de cada reino. */
  private drawLand(byCountry: Record<string, string> | null) {
    const w = this.world;
    const key = `${w.turn.year}|${JSON.stringify(byCountry ?? {})}|${w.provinces.size}|${[...w.provinces.values()].reduce((s, p) => s + (p.countryId ?? 0) * p.id, 0)}`;
    if (key === this.landKey) return;
    this.landKey = key;
    const g = this.land;
    g.clear();
    if (!byCountry) return;
    const tint: Record<string, [number, number]> = { sequia: [0xc8913a, 0.16], invierno: [0xf4f7fb, 0.32], bonanza: [0xe3c766, 0.1], lluvias: [0x5f7f9a, 0.1] };
    for (let i = 0; i < MAP_CELLS; i++) {
      const c = w.countryOfCell(i);
      const k = c ? byCountry[c.id] : undefined;
      const t = k ? tint[k] : undefined;
      if (!t) continue;
      g.fillStyle(t[0], t[1]).fillRect((i % MAP_W) * T, Math.floor(i / MAP_W) * T, T, T);
    }
  }

  update(dt: number) {
    const g = this.g;
    g.clear();
    const w = this.world;
    const byCountry = w.weather && w.weather.year === w.turn.year ? w.weather.byCountry : null;
    this.drawLand(byCountry as Record<string, string> | null);
    const any = byCountry && Object.values(byCountry).some((x) => x === 'lluvias' || x === 'invierno' || x === 'sequia');
    if (!any) {
      this.ps.length = 0;
      return;
    }
    const cam = this.scene.cameras.main;
    const v = cam.worldView;
    const z = cam.zoom;
    const want = Math.min(320, Math.round((cam.width * cam.height) / 3500));
    while (this.ps.length < want) this.ps.push({ x: v.x + Math.random() * v.width, y: v.y + Math.random() * v.height, v: 0.6 + Math.random() * 0.6, kind: 0 });
    this.ps.length = Math.min(this.ps.length, want);
    const sec = dt / 1000;
    const kindAt = (x: number, y: number): 'lluvias' | 'invierno' | 'sequia' | null => {
      const cx = Math.floor(x / T), cy = Math.floor(y / T);
      if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return null;
      const i = cy * MAP_W + cx;
      if (i < 0 || i >= MAP_CELLS) return null;
      const c = w.countryOfCell(i);
      const k = c ? byCountry![c.id] : undefined;
      return k === 'lluvias' || k === 'invierno' || k === 'sequia' ? k : null;
    };
    // Tormenta: de vez en cuando, un relámpago sobre las tierras con lluvias.
    this.flash -= sec;
    if (this.flash < -6 + Math.random() * 3 && Object.values(byCountry!).includes('lluvias')) this.flash = 0.12;
    for (const p of this.ps) {
      const k = kindAt(p.x, p.y);
      if (k === 'lluvias') {
        p.y += (260 * p.v * sec) / Math.max(0.5, z);
        p.x += (40 * sec) / Math.max(0.5, z);
        g.fillStyle(0xbcd4ea, 0.7).fillRect(p.x, p.y, 1.2 / z, 7 / z);
      } else if (k === 'sequia') {
        // Polvo que arrastra el viento.
        p.x += (70 * p.v * sec) / Math.max(0.5, z);
        p.y += (Math.sin((p.x + p.v * 50) / 30) * 8 * sec) / Math.max(0.5, z);
        g.fillStyle(0xc8a060, 0.55).fillRect(p.x, p.y, 2 / z, 1 / z);
      } else if (k === 'invierno') {
        p.y += (45 * p.v * sec) / Math.max(0.5, z);
        p.x += (Math.sin((p.y + p.v * 100) / 20) * 12 * sec) / Math.max(0.5, z);
        g.fillStyle(0xffffff, 0.9).fillRect(p.x, p.y, 2.2 / z, 2.2 / z);
      } else {
        p.y += (120 * sec) / Math.max(0.5, z);
      }
      if (k === 'lluvias' && this.flash > 0) g.fillStyle(0xffffff, 0.04).fillRect(p.x - 40, p.y - 40, 80, 80);
      if (p.y > v.y + v.height || p.x > v.x + v.width || p.x < v.x || p.y < v.y - 20) {
        p.x = v.x + Math.random() * v.width;
        p.y = v.y - Math.random() * 20;
      }
    }
  }
}

/** Para el Máster: guerras (rojo), alianzas (azul) y demás pactos entre capitales. */
export function drawDiplomacyLines(g: Phaser.GameObjects.Graphics, world: WorldModel) {
  g.clear();
  const cap = (id: number): [number, number] | null => {
    const c = world.countries.get(id);
    const a = c?.capital != null ? world.areas.get(c.capital) : undefined;
    return a ? [(a.anchor % MAP_W) * T + T / 2, Math.floor(a.anchor / MAP_W) * T + T / 2] : null;
  };
  const colors: Record<string, number> = { alliance: 0x3f8ad8, nonaggression: 0xb8c4cc, peace: 0xefe4c8, tribute: 0x9b59b6, marriage: 0xe07ab0, trade: 0xe0b040 };
  for (const t of world.diplomacy.treaties) {
    const a = cap(t.a), b = cap(t.b);
    if (!a || !b) continue;
    g.lineStyle(7, 0x2a1f16, 0.6).lineBetween(a[0], a[1], b[0], b[1]);
    g.lineStyle(4, colors[t.kind] ?? 0xffffff, 0.95).lineBetween(a[0], a[1], b[0], b[1]);
  }
  // Guerras: relación por los suelos y sin pacto.
  const ids = [...world.countries.keys()];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const r = world.diplomacy.relations[relationKey(ids[i], ids[j])] ?? 0;
      if (r > -100 || world.diplomacy.treaties.some((t) => (t.a === ids[i] && t.b === ids[j]) || (t.a === ids[j] && t.b === ids[i]))) continue;
      const a = cap(ids[i]), b = cap(ids[j]);
      if (!a || !b) continue;
      // Línea en zigzag roja.
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      const pts: [number, number][] = [];
      for (let d = 0, k = 0; d <= len; d += 18, k++) pts.push([a[0] + ((b[0] - a[0]) * d) / len + nx * (k % 2 ? 7 : -7), a[1] + ((b[1] - a[1]) * d) / len + ny * (k % 2 ? 7 : -7)]);
      for (const [wd, col] of [[8, 0x2a1f16], [4, 0xc8102e]] as const) {
        g.lineStyle(wd, col, 0.95);
        g.beginPath();
        pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.strokePath();
      }
    }
  }
}

/** Iconos de bienes sobre cada provincia (modo de mapa Bienes). */
export function goodsLabels(scene: Phaser.Scene, world: WorldModel): Phaser.GameObjects.Text[] {
  const out: Phaser.GameObjects.Text[] = [];
  for (const [pid, good] of world.goods) {
    const a = world.areas.get(pid);
    if (!a || a.anchor < 0) continue;
    const x = (a.anchor % MAP_W) * T + T / 2, y = Math.floor(a.anchor / MAP_W) * T + T + 6;
    out.push(scene.add.text(x, y, GOODS[good].icon, { fontSize: '28px' }).setOrigin(0.5).setDepth(8.5));
  }
  return out;
}
