import Phaser from 'phaser';
import {
  CULTURES,
  EDGE_RIVER,
  EDGE_ROAD,
  edgeId,
  hasEdge,
  isWater,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  RELIGIONS,
  settlementTier,
  Terrain,
  TILE_PX as T,
} from '@risk/shared';
import type { WorldModel } from '../world';
import { armySize, type TurnSummary } from '@risk/shared';
import { avatarImageData } from '../avatar';
import { DETAIL_ZOOM, MapDetail } from './mapDetail';
import { MapMarks } from './mapMarks';
import { iconTexture } from './markArt';
import { animateBattles, drawDiplomacyLines, goodsLabels, WeatherFx } from './mapEffects';
import { GOODS, revoltRisk } from '@risk/shared';
import { ambient } from '../ambient';

export type MapMode = 'political' | 'terrain' | 'population' | 'happiness' | 'culture' | 'religion' | 'goods' | 'revolt';
export const MAP_MODES: { id: MapMode; name: string }[] = [
  { id: 'political', name: 'Político' },
  { id: 'terrain', name: 'Terreno' },
  { id: 'population', name: 'Población' },
  { id: 'happiness', name: 'Contento' },
  { id: 'culture', name: 'Cultura' },
  { id: 'religion', name: 'Religión' },
  { id: 'goods', name: 'Bienes' },
  { id: 'revolt', name: 'Revueltas' },
];

/** Lo que el editor o la vista de rey le piden al mapa. */
export interface MapController {
  /** true: el botón izquierdo arrastra el mapa en vez de usar la herramienta. */
  leftDragPans(): boolean;
  onCellDown?(cell: number, sub: { fx: number; fy: number; shift?: boolean }): void;
  /** La última Gaceta (para los rumores que comenta la gente). */
  fetchGazette?(): Promise<import('@risk/shared').Gazette | null>;
  /** ¿Se puede arrastrar este ejército (es del rey que mira)? */
  canDragArmy?(armyId: number): boolean;
  /** Se ha soltado un ejército arrastrado sobre una casilla. */
  onArmyDrop?(armyId: number, cell: number): void;
  /** Rutas de marcha a dibujar (punteadas, con los años que tardan). */
  pendingRoutes?(): { from: number; path: number[]; years: number; hidden: boolean }[];
  onCellDrag?(cell: number, sub: { fx: number; fy: number }): void;
  onCellUp?(): void;
  onHover?(cell: number | null): void;
  /** Tamaño del cuadro del cursor (1, 3, 5…) o 0 para no dibujarlo. */
  brushSize?(): number;
  /** País a resaltar (vista de rey) o null. */
  highlightCountry?(): number | null;
  /** Marchas ordenadas este año (solo las del propio rey). */
  pendingMoves?(): { from: number; to: number }[];
  /** Ejército seleccionado (se resalta). */
  selectedArmy?(): number | null;
  onArmyClick?(armyId: number): void;
  /** Reino que mira el mapa (para la niebla del mar); null = lo ve todo (admin). */
  viewerCountry?(): number | null;
  pendingFleetMoves?(): { from: number; to: number }[];
  pendingLandings?(): { zone: number; province: number }[];
  selectedFleet?(): number | null;
  onFleetClick?(fleetId: number): void;
  /** Ojo del Máster encendido: se ve todo y se dibujan guerras y pactos. */
  gmMode?(): boolean;
}

export interface MapSceneData {
  world: WorldModel;
  controller: MapController;
}

// Mapa troceado en texturas de 64×64 casillas (1024 px) para no pasar del
// tamaño máximo de textura de la GPU y repintar solo lo que cambia.
const CHUNK = 64;
const CW = Math.ceil(MAP_W / CHUNK);
const CH = Math.ceil(MAP_H / CHUNK);
const FRAME = 40; // marco de pergamino alrededor del mapa (px de mundo)

// --- Paleta de pergamino (estilo atlas) ---
const INK = '#4a3a2a';
const INK_SOFT = 'rgba(74,58,42,0.55)';
const WATER_DEEP = '#7d9fb0';
const WATER_SHALLOW = '#9dbcc4';
const WATER_LINE = 'rgba(232,240,236,0.55)';
const RIVER = '#4f7fa8';
const ROAD = '#8a6440';
const LAND: Record<number, string> = {
  [Terrain.Plains]: '#dccf9e',
  [Terrain.Forest]: '#cdcb93',
  [Terrain.Hill]: '#d6c393',
  [Terrain.Mountain]: '#d0bd98',
  [Terrain.Desert]: '#ecd9a2',
  [Terrain.River]: '#d8d0a0',
  [Terrain.Marsh]: '#c5c9a2',
  [Terrain.Snow]: '#f1efe6',
  [Terrain.WoodedHills]: '#cdc690',
};

function hash(i: number, salt = 0): number {
  let h = Math.imul(i ^ (0x9e3779b9 + salt), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Escala de calor de 0..1: rojo → amarillo → verde. */
function heat(v: number, reverse = false): string {
  const t = Math.max(0, Math.min(1, reverse ? 1 - v : v));
  const r = t < 0.5 ? 200 : Math.round(200 - (t - 0.5) * 2 * 140);
  const g = t < 0.5 ? Math.round(60 + t * 2 * 150) : 210;
  return `rgba(${r},${g},60,0.55)`;
}

export class MapScene extends Phaser.Scene {
  private world!: WorldModel;
  private ctrl!: MapController;
  private mode: MapMode = 'political';
  private tctx: CanvasRenderingContext2D[] = [];
  private octx: CanvasRenderingContext2D[] = [];
  private ttex: Phaser.Textures.CanvasTexture[] = [];
  private otex: Phaser.Textures.CanvasTexture[] = [];
  private dirtyT = new Set<number>();
  private dirtyO = new Set<number>();
  private cursor!: Phaser.GameObjects.Graphics;
  private selection!: Phaser.GameObjects.Graphics;
  private labels: Phaser.GameObjects.Text[] = [];
  private rulers: Phaser.GameObjects.Image[] = [];
  private armyTokens: Phaser.GameObjects.Container[] = [];
  private retinues: Phaser.GameObjects.Container[] = [];
  private fleetTokens: Phaser.GameObjects.Container[] = [];
  private seaLabels: Phaser.GameObjects.Text[] = [];
  private arrows!: Phaser.GameObjects.Graphics;
  private routeLabels: Phaser.GameObjects.Text[] = [];
  private details!: Phaser.GameObjects.Graphics;
  private caravans: Phaser.GameObjects.Container[] = [];
  private marks?: MapMarks;
  private tokenScale = 1;
  private detail: MapDetail | null = null;
  private overlayImgs: Phaser.GameObjects.Image[] = [];
  private weatherFx: WeatherFx | null = null;
  private gmLines!: Phaser.GameObjects.Graphics;
  private goodsTexts: Phaser.GameObjects.Text[] = [];
  private ambientTimer = 0;
  private provinceLabels: Phaser.GameObjects.Text[] = [];
  private layoutZoom = -1;
  private labelTimer: Phaser.Time.TimerEvent | null = null;
  private unsub: (() => void) | null = null;
  private painting = false;
  private panning: { x: number; y: number; sx: number; sy: number } | null = null;
  private spaceDown = false;
  private hoverCell: number | null = null;

  constructor() {
    super('map');
  }

  init(data: MapSceneData) {
    this.world = data.world;
    this.ctrl = data.controller;
  }

  create() {
    // Solo en local (pruebas): acceso a la escena desde la consola.
    if (/^(localhost|127.0.0.1)$/.test(location.hostname)) (window as unknown as { __rbMap?: unknown }).__rbMap = this;
    this.tctx = [];
    this.octx = [];
    this.ttex = [];
    this.otex = [];
    this.drawFrame();
    for (let cy = 0; cy < CH; cy++) {
      for (let cx = 0; cx < CW; cx++) {
        const k = cy * CW + cx;
        const w = Math.min(CHUNK, MAP_W - cx * CHUNK) * T;
        const h = Math.min(CHUNK, MAP_H - cy * CHUNK) * T;
        for (const [list, ctxs, key] of [
          [this.ttex, this.tctx, `map-t-${k}`],
          [this.otex, this.octx, `map-o-${k}`],
        ] as const) {
          if (this.textures.exists(key)) this.textures.remove(key);
          const tex = this.textures.createCanvas(key, w, h)!;
          list.push(tex);
          ctxs.push(tex.getContext());
        }
      }
    }
    for (let k = 0; k < CW * CH; k++) this.add.image((k % CW) * CHUNK * T, Math.floor(k / CW) * CHUNK * T, `map-t-${k}`).setOrigin(0);
    // La capa de detalle (al acercar) va entre el terreno y la capa política.
    this.overlayImgs = [];
    for (let k = 0; k < CW * CH; k++) this.overlayImgs.push(this.add.image((k % CW) * CHUNK * T, Math.floor(k / CW) * CHUNK * T, `map-o-${k}`).setOrigin(0).setDepth(0.4));
    this.selection = this.add.graphics().setDepth(5);
    this.cursor = this.add.graphics().setDepth(6);
    this.arrows = this.add.graphics().setDepth(11);
    this.gmLines = this.add.graphics().setDepth(10.5).setVisible(false);
    this.weatherFx = new WeatherFx(this, this.world);
    this.details = this.add.graphics().setDepth(4).setVisible(false);
    this.drawCompass();

    this.redrawAll();
    this.detail = new MapDetail(this, this.world, (ctx, tier, capital, walled, flag) => this.settlement(ctx, 0, 0, tier, capital, walled, flag));
    this.drawArmies();
    this.drawDetails();
    this.marks = new MapMarks(this, this.world, () => this.ctrl.fetchGazette?.() ?? Promise.resolve(null));
    this.unsub = this.world.on((e) => {
      if (e.type === 'marks' || e.type === 'snapshot') this.marks?.rebuild();
      if (e.type === 'resolved') this.marks?.celebrate();
      if (e.type === 'snapshot' || e.type === 'provinces' || e.type === 'countries') {
        this.drawDetails();
        this.detail?.rebuild();
      }
      if (e.type === 'cells') {
        this.redrawCells(e.cells);
        this.detail?.cellsChanged(e.cells);
      }
      else if (e.type === 'snapshot') {
        this.redrawAll();
        this.drawArmies();
      } else if (e.type === 'armies') this.drawArmies();
      else if (e.type === 'naval') {
        this.redrawOverlay();
        this.drawArmies();
      }
      else if (e.type === 'resolved') this.animateTurn(e.summary);
      else if (e.type === 'visible' || e.type === 'history') this.redrawOverlay();
      else if (e.type === 'diplomacy') drawDiplomacyLines(this.gmLines, this.world);
      else if (e.type === 'provinces' || e.type === 'countries') {
        this.redrawOverlay();
        this.drawArmies();
      }
    });
    this.events.once('shutdown', () => {
      this.unsub?.();
      this.labelTimer?.remove();
      this.detail?.destroy();
      this.detail = null;
      this.weatherFx?.destroy();
      this.weatherFx = null;
      ambient.setMix({ sea: 0, wind: 0, birds: 0, town: 0 });
    });

    // Cámara: el mapa entero cabe al entrar.
    const cam = this.cameras.main;
    cam.setBackgroundColor('#2a1f16');
    this.fitCamera();
    this.scale.on('resize', () => this.fitCamera(true));

    this.input.mouse?.disableContextMenu();
    // Zoom hacia donde apunta el ratón: el punto del mapa bajo el cursor no se mueve.
    // (Se calcula a mano porque la matriz de la cámara no se actualiza hasta el siguiente frame.)
    this.input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      const z0 = cam.zoom;
      const z1 = Phaser.Math.Clamp(z0 * (dy > 0 ? 0.85 : 1.18), this.minZoom(), 4);
      if (z1 === z0) return;
      const hw = cam.width / 2, hh = cam.height / 2;
      const wx = cam.scrollX + hw + (p.x - hw) / z0;
      const wy = cam.scrollY + hh + (p.y - hh) / z0;
      cam.setZoom(z1);
      cam.setScroll(wx - hw - (p.x - hw) / z1, wy - hh - (p.y - hh) / z1);
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', () => this.onUp());
    this.input.on('pointerupoutside', () => this.onUp());
    this.input.on('gameout', () => {
      this.hoverCell = null;
      this.ctrl.onHover?.(null);
      this.drawCursor();
    });
    const kb = this.input.keyboard;
    kb?.on('keydown-SPACE', () => (this.spaceDown = true));
    kb?.on('keyup-SPACE', () => (this.spaceDown = false));
  }

  // --- modos y API para el editor / vista de rey ---

  setMode(mode: MapMode) {
    this.mode = mode;
    for (const t of this.goodsTexts) t.destroy();
    this.goodsTexts = mode === 'goods' ? goodsLabels(this, this.world) : [];
    this.redrawOverlay();
  }

  getMode() {
    return this.mode;
  }

  refreshCursor() {
    this.drawCursor();
  }

  /** Vuelve a pintar el resaltado (p. ej. cuando al rey le asignan un país). */
  refreshOverlay() {
    this.redrawOverlay();
  }

  private flash?: Phaser.GameObjects.Graphics;
  private histLayer: Phaser.GameObjects.GameObject[] = [];

  /** Bordes de una provincia con un color (contorno de tinta debajo). */
  private outlineProvince(g: Phaser.GameObjects.Graphics, pid: number, color: number, width = 3) {
    const pm = this.world.provinceMap;
    for (const [w, col, al] of [[width + 3, 0x4a3a2a, 0.8], [width, color, 1]] as const) {
      g.lineStyle(w, col, al);
      for (let i = 0; i < pm.length; i++) {
        if (pm[i] !== pid) continue;
        const cx = (i % MAP_W) * T, cy = Math.floor(i / MAP_W) * T;
        if (i % MAP_W === 0 || pm[i - 1] !== pid) g.lineBetween(cx, cy, cx, cy + T);
        if (i % MAP_W === MAP_W - 1 || pm[i + 1] !== pid) g.lineBetween(cx + T, cy, cx + T, cy + T);
        if (i < MAP_W || pm[i - MAP_W] !== pid) g.lineBetween(cx, cy, cx + T, cy);
        if (i >= pm.length - MAP_W || pm[i + MAP_W] !== pid) g.lineBetween(cx, cy + T, cx + T, cy + T);
      }
    }
  }

  /**
   * Historia animada: sobre el mapa de ese año, las conquistas (contorno del
   * nuevo dueño), las batallas (espadas que laten), las escenas y un rótulo con
   * el año y los titulares de la Gaceta. null lo quita.
   */
  historyOverlay(f: import('@risk/shared').HistoryFrame | null) {
    for (const o of this.histLayer) o.destroy();
    this.histLayer = [];
    if (!f) return;
    const at = (pid: number) => {
      const a = this.world.areas.get(pid);
      return a && a.anchor >= 0 ? { x: (a.anchor % MAP_W) * T + T / 2, y: Math.floor(a.anchor / MAP_W) * T + T / 2 } : null;
    };
    const colorOf = (id: number | null) => Phaser.Display.Color.HexStringToColor(f.countries.find((c) => c.id === id)?.color ?? '#9e9e9e').color;
    const g = this.add.graphics().setDepth(12.5);
    this.histLayer.push(g);
    for (const q of f.conquests ?? []) this.outlineProvince(g, q.province, colorOf(q.to), 4);
    this.tweens.add({ targets: g, alpha: 0.35, duration: 500, yoyo: true, repeat: -1 });
    if (!this.textures.exists('hist-swords')) {
      const t = this.textures.createCanvas('hist-swords', 16, 16)!;
      const c = t.getContext();
      const px = (col: string, x: number, y: number, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
      for (let k = 0; k < 11; k++) { px('#4a3a2a', 2 + k, 2 + k, 2, 2); px('#4a3a2a', 12 - k, 2 + k, 2, 2); }
      for (let k = 0; k < 9; k++) { px('#e8edf0', 3 + k, 3 + k); px('#e8edf0', 12 - k, 3 + k); }
      px('#c9921e', 2, 11, 3, 1); px('#c9921e', 11, 11, 3, 1); px('#c9921e', 2, 12, 1, 2); px('#c9921e', 13, 12, 1, 2);
      t.refresh();
    }
    for (const b of f.battles ?? []) {
      const p = at(b.province);
      if (!p) continue;
      const ring = this.add.circle(p.x, p.y, 10, colorOf(b.winner), 0).setStrokeStyle(3, 0xc8102e, 1).setDepth(12.6);
      const sw = this.add.image(p.x, p.y, 'hist-swords').setScale(2).setDepth(12.7);
      this.tweens.add({ targets: ring, scale: 2.6, alpha: 0, duration: 900, repeat: -1 });
      this.tweens.add({ targets: sw, scale: 2.4, duration: 450, yoyo: true, repeat: -1 });
      this.histLayer.push(ring, sw);
    }
    for (const sc of (f.scenes ?? []).slice(0, 30)) {
      const p = at(sc.province);
      if (!p) continue;
      const key = iconTexture(this, sc.scene, f.countries.find((c) => c.id === sc.country)?.color ?? '#7a1f2b', false);
      this.histLayer.push(this.add.image(p.x + 12, p.y - 2, key).setOrigin(0.5, 1).setScale(1.4).setDepth(12.4));
    }
    // Rótulo fijo en pantalla (también sale en el vídeo).
    const cam = this.cameras.main;
    const title = this.add.text(cam.width / 2, 96, `Año ${f.year}`, { fontFamily: 'Georgia, serif', fontSize: '34px', color: '#f3e6c4', stroke: '#2a1f16', strokeThickness: 6 }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(30);
    const lines = (f.headlines ?? []).join('  ·  ');
    const sub = this.add.text(cam.width / 2, 140, lines, { fontFamily: 'Georgia, serif', fontSize: '15px', color: '#fff1a8', stroke: '#2a1f16', strokeThickness: 4, wordWrap: { width: cam.width * 0.8 }, align: 'center' }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(30);
    // El zoom de la cámara no debe agrandar el rótulo.
    // Con scrollFactor 0, la cámara sigue escalando desde su centro: se compensa.
    const sy = (y: number) => cam.height / 2 + (y - cam.height / 2) / cam.zoom;
    for (const t of [title, sub]) t.setScale(1 / cam.zoom).setPosition(cam.width / 2, sy(t === title ? 96 : 140));
    this.histLayer.push(title, sub);
  }

  /** Vuela hasta una provincia (buscador y enlaces) y la rodea con un contorno dorado que parpadea. */
  flyToProvince(pid: number) {
    const a = this.world.areas.get(pid);
    if (!a || a.anchor < 0) return;
    const cam = this.cameras.main;
    const x = (a.anchor % MAP_W) * T + T / 2, y = Math.floor(a.anchor / MAP_W) * T + T / 2;
    // Salto directo (fiable aunque la pestaña vaya lenta) y se acerca lo bastante para ver el detalle.
    cam.setZoom(Math.max(cam.zoom, 1.8));
    cam.centerOn(x, y);
    // Contorno: los bordes de las casillas de la provincia.
    this.flash?.destroy();
    const g = this.add.graphics().setDepth(11.5);
    const pm = this.world.provinceMap;
    const line = (w: number, col: number, alpha: number) => {
      g.lineStyle(w, col, alpha);
      for (let i = 0; i < pm.length; i++) {
        if (pm[i] !== pid) continue;
        const cx = (i % MAP_W) * T, cy = Math.floor(i / MAP_W) * T;
        if ((i % MAP_W) === 0 || pm[i - 1] !== pid) g.lineBetween(cx, cy, cx, cy + T);
        if ((i % MAP_W) === MAP_W - 1 || pm[i + 1] !== pid) g.lineBetween(cx + T, cy, cx + T, cy + T);
        if (i < MAP_W || pm[i - MAP_W] !== pid) g.lineBetween(cx, cy, cx + T, cy);
        if (i >= pm.length - MAP_W || pm[i + MAP_W] !== pid) g.lineBetween(cx, cy + T, cx + T, cy + T);
      }
    };
    line(6, 0x4a3a2a, 0.8);
    line(3, 0xe0b040, 1);
    this.flash = g;
    this.tweens.add({ targets: g, alpha: 0.25, duration: 450, yoyo: true, repeat: 5, onComplete: () => g.destroy() });
  }

  focusCell(cell: number) {
    // Desde el mapa entero no se puede centrar una esquina: se acerca primero.
    if (this.cameras.main.zoom < 0.9) this.cameras.main.setZoom(1);
    this.cameras.main.centerOn((cell % MAP_W) * T + T / 2, Math.floor(cell / MAP_W) * T + T / 2);
  }

  /** Ficha de cada ejército sobre su provincia (estandarte con su tamaño) y flechas de marcha. */
  /** El rey de viaje: su séquito (jinetes, carro y estandarte) se mueve por el mapa. */
  private drawRetinues() {
    for (const r of this.retinues) {
      this.tweens.killTweensOf(r);
      r.destroy();
    }
    this.retinues = [];
    for (const c of this.world.countries.values()) {
      const j = c.ruler?.journey;
      const loc = c.ruler?.king?.location;
      if (!j || j.done || loc == null) continue;
      const area = this.world.areas.get(loc);
      if (!area) continue;
      const x = (area.anchor % MAP_W) * T + 14, y = Math.floor(area.anchor / MAP_W) * T - 6;
      const col = Phaser.Display.Color.HexStringToColor(c.color).color;
      const g = this.add.graphics();
      // Carro.
      g.fillStyle(0x2a1f16, 1).fillRect(-14, 2, 12, 7);
      g.fillStyle(0xefe8d6, 1).fillRect(-13, 0, 10, 5);
      g.fillStyle(0x2a1f16, 1).fillRect(-12, 9, 3, 3).fillRect(-6, 9, 3, 3);
      // Dos jinetes.
      for (const dx of [2, 12]) {
        g.fillStyle(0x6e4a2e, 1).fillRect(dx, 4, 9, 5);
        g.fillStyle(0x2a1f16, 1).fillRect(dx + 1, 9, 1, 3).fillRect(dx + 7, 9, 1, 3);
        g.fillStyle(col, 1).fillRect(dx + 3, -1, 4, 5);
        g.fillStyle(0xe8c39e, 1).fillRect(dx + 4, -3, 2, 2);
      }
      g.fillStyle(0xc9921e, 1).fillRect(16, -5, 4, 2);
      // Estandarte del reino.
      g.fillStyle(0x2a1f16, 1).fillRect(22, -12, 1, 20);
      g.fillStyle(col, 1).fillRect(23, -12, 9, 6);
      const ct = this.add.container(x, y, [g]).setDepth(10.5);
      this.tweens.add({ targets: ct, y: y - 2, duration: 300, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.tweens.add({ targets: ct, x: x + 6, duration: 2200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.retinues.push(ct);
    }
  }

  drawArmies() {
    this.drawRetinues();
    for (const t of this.armyTokens) t.destroy();
    this.armyTokens = [];
    const w = this.world;
    const perProvince = new Map<number, number>();
    const selected = this.ctrl.selectedArmy?.() ?? null;
    for (const a of w.armies) {
      const area = w.areas.get(a.province);
      if (!area) continue;
      const k = perProvince.get(a.province) ?? 0;
      perProvince.set(a.province, k + 1);
      // Varios ejércitos en la misma provincia se ponen en filas de tres, sin
      // taparse entre sí ni con la ciudad, para poder pulsarlos y arrastrarlos.
      const ts = this.tokenScale;
      const x = (area.anchor % MAP_W) * T - 20 * ts - (k % 3) * 34 * ts;
      const y = Math.floor(area.anchor / MAP_W) * T + 8 * ts + Math.floor(k / 3) * 34 * ts;
      const color = Phaser.Display.Color.HexStringToColor(w.countries.get(a.countryId)?.color ?? '#7a1f2b').color;
      const men = armySize(a.units);
      const label = (a.approx ? '~' : '') + (men >= 1000 ? (men / 1000).toFixed(1).replace('.0', '') + 'k' : String(men));
      const g = this.add.graphics();
      // Asta y estandarte de pixel art.
      g.fillStyle(0x2a1f16, 1).fillRect(0, -18, 2, 22);
      g.fillStyle(0x2a1f16, 1).fillRect(1, -18, 16, 11);
      g.fillStyle(color, 1).fillRect(2, -17, 14, 9);
      g.fillStyle(0xefe4c8, 0.9).fillRect(2, -17, 14, 2);
      if (a.id === selected) g.lineStyle(2, 0xfff1a8, 1).strokeRect(-3, -21, 24, 28);
      const txt = this.add.text(8, 6, label, { fontFamily: 'Courier New, monospace', fontSize: '11px', color: '#efe4c8', stroke: '#2a1f16', strokeThickness: 3 }).setOrigin(0.5, 0);
      const c = this.add.container(x, y, [g, txt]).setDepth(10).setSize(24, 30);
      // De lejos solo se sabe más o menos cuántos son; las marchas ocultas propias se ven en sombra.
      if (a.approx) c.setAlpha(0.8);
      if (a.hidden) {
        c.setAlpha(0.5);
        g.lineStyle(1, 0xefe4c8, 0.9).strokeRect(-2, -20, 22, 14);
      }
      c.setInteractive(new Phaser.Geom.Rectangle(-4, -20, 26, 40), Phaser.Geom.Rectangle.Contains);
      const draggable = !!this.ctrl.canDragArmy?.(a.id);
      let dragged = false;
      c.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        if (p.rightButtonDown()) return;
        ev.stopPropagation();
        // Los propios se seleccionan al soltar: si se seleccionaran al pulsar,
        // el estandarte se redibujaría y no se podría arrastrar.
        if (!draggable) this.ctrl.onArmyClick?.(a.id);
        else dragged = false;
      });
      if (draggable) {
        // Arrastrar el estandarte hasta el destino: el juego traza la ruta.
        this.input.setDraggable(c);
        const home = { x, y };
        c.on('dragstart', () => {
          dragged = true;
          c.setDepth(13);
        });
        c.on('drag', (_p: Phaser.Input.Pointer, dx: number, dy: number) => c.setPosition(dx, dy));
        c.on('pointerup', (p: Phaser.Input.Pointer) => {
          if (!dragged && !p.rightButtonReleased()) this.ctrl.onArmyClick?.(a.id);
        });
        c.on('dragend', (p: Phaser.Input.Pointer) => {
          const cell = this.cellAt(p);
          c.setPosition(home.x, home.y).setDepth(10);
          if (cell && Math.hypot(p.upX - p.downX, p.upY - p.downY) > 8) this.ctrl.onArmyDrop?.(a.id, cell.cell);
        });
      }
      c.setScale(this.tokenScale);
      this.armyTokens.push(c);
    }
    for (const t of this.fleetTokens) t.destroy();
    this.fleetTokens = [];
    const selF = this.ctrl.selectedFleet?.() ?? null;
    const perZone = new Map<number, number>();
    for (const f of w.fleets) {
      const z = w.zones.get(f.zone);
      if (!z) continue;
      const k = perZone.get(f.zone) ?? 0;
      perZone.set(f.zone, k + 1);
      const x = (z.anchor % MAP_W) * T + k * 26 - 10;
      const y = Math.floor(z.anchor / MAP_W) * T + 6;
      const color = Phaser.Display.Color.HexStringToColor(w.countries.get(f.countryId)?.color ?? '#7a1f2b').color;
      const n = f.ships.galleon + f.ships.galley + f.ships.transport;
      const g = this.add.graphics();
      // Barco de pixel art: casco, mástil y vela con el color del reino.
      g.fillStyle(0x2a1f16, 1).fillRect(-12, 2, 24, 6).fillRect(-9, 8, 18, 2);
      g.fillStyle(0x8a6440, 1).fillRect(-11, 3, 22, 3);
      g.fillStyle(0x2a1f16, 1).fillRect(-1, -16, 2, 18);
      g.fillStyle(color, 1).fillRect(1, -15, 9, 10);
      g.fillStyle(0xefe4c8, 1).fillRect(-9, -13, 8, 9);
      if (f.cargo.length) g.fillStyle(0xc9921e, 1).fillRect(-6, -1, 4, 3);
      if (f.id === selF) g.lineStyle(2, 0xfff1a8, 1).strokeRect(-15, -19, 30, 32);
      const txt = this.add.text(0, 11, String(n), { fontFamily: 'Courier New, monospace', fontSize: '11px', color: '#efe4c8', stroke: '#2a1f16', strokeThickness: 3 }).setOrigin(0.5, 0);
      const c = this.add.container(x, y, [g, txt]).setDepth(10).setSize(30, 34);
      c.setInteractive(new Phaser.Geom.Rectangle(-15, -18, 30, 42), Phaser.Geom.Rectangle.Contains);
      c.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, ev: Phaser.Types.Input.EventData) => {
        if (p.rightButtonDown()) return;
        ev.stopPropagation();
        this.ctrl.onFleetClick?.(f.id);
      });
      this.tweens.add({ targets: c, y: y - 2, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: Math.random() * 1000 });
      c.setScale(this.tokenScale);
      this.fleetTokens.push(c);
    }
    this.refreshOrders();
  }

  /** Flechas de las marchas ordenadas este año. */
  refreshOrders() {
    const g = this.arrows;
    if (!g) return;
    g.clear();
    const w = this.world;
    const cellXY = (cell: number): [number, number] => [(cell % MAP_W) * T + T / 2, Math.floor(cell / MAP_W) * T + T / 2];
    // Rumbos de las flotas (azul) y desembarcos (rojo).
    const arrow = (a: [number, number], b: [number, number], color: number) => {
      const [x1, y1] = a, [x2, y2] = b;
      g.lineStyle(5, 0x2a1f16, 0.8).lineBetween(x1, y1, x2, y2);
      g.lineStyle(3, color, 1).lineBetween(x1, y1, x2, y2);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      g.fillStyle(color, 1).fillTriangle(x2, y2, x2 - Math.cos(ang - 0.45) * 14, y2 - Math.sin(ang - 0.45) * 14, x2 - Math.cos(ang + 0.45) * 14, y2 - Math.sin(ang + 0.45) * 14);
    };
    for (const m of this.ctrl.pendingFleetMoves?.() ?? []) {
      const a = w.zones.get(m.from), b = w.zones.get(m.to);
      if (a && b) arrow(cellXY(a.anchor), cellXY(b.anchor), 0x5fa8d3);
    }
    for (const l of this.ctrl.pendingLandings?.() ?? []) {
      const z = w.zones.get(l.zone), p = w.areas.get(l.province);
      if (z && p) arrow(cellXY(z.anchor), cellXY(p.anchor), 0xc8102e);
    }
    for (const t of this.routeLabels) t.destroy();
    this.routeLabels = [];
    const routes = this.ctrl.pendingRoutes?.();
    if (routes) {
      for (const r of routes) {
        const pts = [r.from, ...r.path].map((p) => w.areas.get(p)).filter((a): a is NonNullable<typeof a> => !!a).map((a) => cellXY(a.anchor));
        if (pts.length < 2) continue;
        const color = r.hidden ? 0x9fb3c8 : 0xe0b040;
        // Línea de puntos, con un borde oscuro para que se lea sobre cualquier terreno.
        for (let i = 1; i < pts.length; i++) {
          const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
          const len = Math.hypot(x2 - x1, y2 - y1);
          const ts = this.tokenScale;
          for (let d = 0; d < len; d += 9 * ts) {
            const px = x1 + ((x2 - x1) * d) / len, py = y1 + ((y2 - y1) * d) / len;
            g.fillStyle(0x2a1f16, 0.9).fillRect(px - 3 * ts, py - 3 * ts, 6 * ts, 6 * ts);
            g.fillStyle(color, 1).fillRect(px - 2 * ts, py - 2 * ts, 4 * ts, 4 * ts);
          }
          g.fillStyle(color, 1).fillCircle(x2, y2, (i === pts.length - 1 ? 5 : 3) * ts);
        }
        const [ex, ey] = pts[pts.length - 1];
        const txt = this.add.text(ex, ey - 10, r.years <= 1 ? 'este año' : `${r.years} años`, { fontFamily: 'Courier New, monospace', fontSize: '12px', color: '#fff1a8', stroke: '#2a1f16', strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(12).setScale(this.tokenScale);
        this.routeLabels.push(txt);
      }
    }
    for (const m of routes ? [] : this.ctrl.pendingMoves?.() ?? []) {
      const a = w.areas.get(m.from), b = w.areas.get(m.to);
      if (!a || !b) continue;
      const x1 = (a.anchor % MAP_W) * T + T / 2, y1 = Math.floor(a.anchor / MAP_W) * T + T / 2;
      const x2 = (b.anchor % MAP_W) * T + T / 2, y2 = Math.floor(b.anchor / MAP_W) * T + T / 2;
      g.lineStyle(5, 0x2a1f16, 0.9).lineBetween(x1, y1, x2, y2);
      g.lineStyle(3, 0xc9921e, 1).lineBetween(x1, y1, x2, y2);
      const ang = Math.atan2(y2 - y1, x2 - x1);
      g.fillStyle(0xc9921e, 1).fillTriangle(
        x2, y2,
        x2 - Math.cos(ang - 0.45) * 14, y2 - Math.sin(ang - 0.45) * 14,
        x2 - Math.cos(ang + 0.45) * 14, y2 - Math.sin(ang + 0.45) * 14,
      );
    }
  }

  /** Caravanas de las rutas comerciales (el resto del detalle lo pinta MapDetail). */
  drawDetails() {
    const w = this.world;
    const cx = (c: number) => (c % MAP_W) * T, cy = (c: number) => Math.floor(c / MAP_W) * T;
    // Caravanas que van y vienen por las rutas comerciales.
    for (const c of this.caravans) {
      this.tweens.killTweensOf(c);
      c.destroy();
    }
    this.caravans = [];
    for (const route of w.tradeRoutes) {
      const pts = route.map((p) => w.areas.get(p)).filter((x): x is NonNullable<typeof x> => !!x).map((x) => ({ x: cx(x.anchor) + T / 2, y: cy(x.anchor) + T / 2 }));
      if (pts.length < 2) continue;
      const cg = this.add.graphics();
      cg.fillStyle(0x2a1f16, 1).fillRect(-6, -4, 12, 7);
      cg.fillStyle(0xd8c9a0, 1).fillRect(-5, -6, 10, 5);
      cg.fillStyle(0x6d4c41, 1).fillRect(-4, 3, 2, 2).fillRect(2, 3, 2, 2).fillRect(7, -2, 4, 4);
      const c = this.add.container(pts[0].x, pts[0].y, [cg]).setDepth(9).setVisible(false);
      this.tweens.chain({ targets: c, loop: -1, tweens: [...pts.slice(1), ...pts.slice(0, -1).reverse()].map((p) => ({ x: p.x, y: p.y, duration: 1800 })) });
      this.caravans.push(c);
    }
  }

  /** Fin de año: las provincias que cambian de dueño se iluminan una tras otra y hay espadas cruzadas en cada batalla. */
  animateTurn(s: TurnSummary) {
    this.animateNaval(s);
    const w = this.world;
    s.conquests.forEach((c, i) => {
      const color = c.to > 0 ? Phaser.Display.Color.HexStringToColor(w.countries.get(c.to)?.color ?? '#ffffff').color : 0xffffff;
      const g = this.add.graphics().setDepth(9).setAlpha(0);
      g.fillStyle(color, 0.75);
      const pm = w.provinceMap;
      for (let k = 0; k < MAP_CELLS; k++) if (pm[k] === c.province) g.fillRect((k % MAP_W) * T, Math.floor(k / MAP_W) * T, T, T);
      this.tweens.add({ targets: g, alpha: 1, duration: 450, delay: i * 350, yoyo: true, repeat: 2, onComplete: () => g.destroy() });
    });
    // Batallas: los estandartes cargan, chocan y el vencido cae.
    animateBattles(this, w, s);
  }

  /** Cañonazos en las zonas donde hubo batalla naval. */
  private animateNaval(s: TurnSummary) {
    (s.naval ?? []).forEach((b, i) => {
      const z = this.world.zones.get(b.zone);
      if (!z) return;
      const x = (z.anchor % MAP_W) * T, y = Math.floor(z.anchor / MAP_W) * T;
      for (let k = 0; k < 8; k++) {
        const puff = this.add.graphics().setDepth(12);
        puff.fillStyle(k % 2 ? 0xffd27a : 0xe8e2d6, 1).fillCircle(0, 0, 6);
        puff.setPosition(x + (Math.random() - 0.5) * 70, y + (Math.random() - 0.5) * 40).setScale(0.2).setAlpha(0);
        this.tweens.add({ targets: puff, scale: 2.2, alpha: { from: 1, to: 0 }, duration: 900, delay: 400 + i * 400 + k * 220, repeat: 2, onComplete: () => puff.destroy() });
      }
    });
  }

  /** Resalta el contorno de una provincia (o nada con null). */
  showSelection(provinceId: number | null) {
    const g = this.selection;
    g.clear();
    if (!provinceId) return;
    const pm = this.world.provinceMap;
    g.lineStyle(3, 0xfff1a8, 1);
    g.beginPath();
    for (let i = 0; i < MAP_CELLS; i++) {
      if (pm[i] !== provinceId) continue;
      const x = i % MAP_W, y = Math.floor(i / MAP_W);
      const px = x * T, py = y * T;
      if (x === 0 || pm[i - 1] !== provinceId) { g.moveTo(px, py); g.lineTo(px, py + T); }
      if (x === MAP_W - 1 || pm[i + 1] !== provinceId) { g.moveTo(px + T, py); g.lineTo(px + T, py + T); }
      if (y === 0 || pm[i - MAP_W] !== provinceId) { g.moveTo(px, py); g.lineTo(px + T, py); }
      if (y === MAP_H - 1 || pm[i + MAP_W] !== provinceId) { g.moveTo(px, py + T); g.lineTo(px + T, py + T); }
    }
    g.strokePath();
  }

  // --- cámara y ratón ---

  private minZoom() {
    const { width, height } = this.scale;
    return Math.min(width / (MAP_W * T), height / (MAP_H * T)) * 0.7;
  }

  /**
   * Límites de la cámara: el mapa con margen, y nunca más pequeños que la
   * pantalla con el zoom mínimo (si no, Phaser pega el mapa arriba del todo
   * en pantallas verticales, como las del móvil).
   */
  private updateBounds() {
    const W = MAP_W * T, H = MAP_H * T;
    const z = this.minZoom();
    const bw = Math.max(W * 1.5, this.scale.width / z), bh = Math.max(H * 1.5, this.scale.height / z);
    this.cameras.main.setBounds(W / 2 - bw / 2, H / 2 - bh / 2, bw, bh);
  }

  /** El mapa entero a la vista (para grabar la historia). */
  fitWholeMap() {
    this.fitCamera(false);
  }

  private fitCamera(onlyClamp = false) {
    const cam = this.cameras.main;
    const { width, height } = this.scale;
    this.updateBounds();
    if (onlyClamp) {
      if (cam.zoom < this.minZoom()) cam.setZoom(this.minZoom());
      return;
    }
    const W = MAP_W * T + FRAME * 2, H = MAP_H * T + FRAME * 2;
    let z = Math.min(width / W, height / H) * 0.97;
    // En vertical (móvil) el mapa entero quedaría como una tira: se acerca
    // hasta llenar buena parte del alto y se puede deslizar a los lados.
    if (height > width) z = Math.max(z, Math.min((height * 0.62) / H, (width * 2.4) / W));
    cam.setZoom(z);
    cam.centerOn((MAP_W * T) / 2, (MAP_H * T) / 2);
    this.layoutZoom = -1;
  }

  private cellAt(p: Phaser.Input.Pointer): { cell: number; fx: number; fy: number } | null {
    const w = this.cameras.main.getWorldPoint(p.x, p.y);
    const x = Math.floor(w.x / T), y = Math.floor(w.y / T);
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
    return { cell: y * MAP_W + x, fx: w.x / T - x, fy: w.y / T - y };
  }

  private onDown(p: Phaser.Input.Pointer) {
    const panButton = p.rightButtonDown() || p.middleButtonDown();
    if (panButton || this.spaceDown || this.ctrl.leftDragPans()) {
      const cam = this.cameras.main;
      this.panning = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
      if (!panButton && !this.spaceDown) {
        const c = this.cellAt(p);
        if (c) this.ctrl.onCellDown?.(c.cell, { ...c, shift: !!(p.event as MouseEvent | undefined)?.shiftKey });
      }
      return;
    }
    const c = this.cellAt(p);
    if (!c) return;
    this.painting = true;
    this.ctrl.onCellDown?.(c.cell, c);
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (this.panning) {
      const cam = this.cameras.main;
      cam.scrollX = this.panning.sx - (p.x - this.panning.x) / cam.zoom;
      cam.scrollY = this.panning.sy - (p.y - this.panning.y) / cam.zoom;
    }
    const c = this.cellAt(p);
    const cell = c?.cell ?? null;
    if (cell !== this.hoverCell) {
      this.hoverCell = cell;
      this.ctrl.onHover?.(cell);
      this.drawCursor();
    }
    if (this.painting && c) this.ctrl.onCellDrag?.(c.cell, c);
  }

  private onUp() {
    if (this.painting) this.ctrl.onCellUp?.();
    this.painting = false;
    this.panning = null;
  }

  private drawCursor() {
    this.cursor.clear();
    const size = this.ctrl.brushSize?.() ?? 0;
    if (this.hoverCell === null || size <= 0) return;
    const x = this.hoverCell % MAP_W, y = Math.floor(this.hoverCell / MAP_W);
    const r = Math.floor(size / 2);
    this.cursor.lineStyle(2, 0x2a1f16, 0.9);
    this.cursor.strokeRect((x - r) * T, (y - r) * T, size * T, size * T);
  }

  update(_time: number, delta: number) {
    // Con zoom aparece la capa de detalle, la vida de los caminos y las caravanas.
    const z = this.cameras.main.zoom;
    this.detail?.update(delta);
    this.marks?.update(delta);
    this.weatherFx?.update(delta);
    this.ambientTimer -= delta;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 500;
      this.updateAmbient();
    }
    const gmOn = !!this.ctrl.gmMode?.();
    if (gmOn !== this.gmLines.visible) {
      if (gmOn) drawDiplomacyLines(this.gmLines, this.world);
      this.gmLines.setVisible(gmOn);
    }
    // De cerca, el color de los reinos se aclara para que se vea el detalle.
    const oa = this.mode === 'political' && z >= DETAIL_ZOOM ? 0.55 : 1;
    if (this.overlayImgs[0] && this.overlayImgs[0].alpha !== oa) for (const im of this.overlayImgs) im.setAlpha(oa);
    for (const c of this.caravans) c.setVisible(z >= 1.1);
    // Con el mapa alejado, los estandartes y los barcos crecen para que se vean y se puedan arrastrar.
    const tokenScale = Math.max(1, 0.8 / z);
    if (Math.abs(tokenScale - this.tokenScale) / this.tokenScale > 0.15) {
      this.tokenScale = tokenScale;
      this.drawArmies();
    }
    // Los rótulos se recolocan cuando cambia el zoom.
    if (this.cameras.main.zoom !== this.layoutZoom && (this.labels.length || this.provinceLabels.length || this.seaLabels.length)) this.layoutLabels();
    for (const k of this.dirtyT) this.ttex[k].refresh();
    for (const k of this.dirtyO) this.otex[k].refresh();
    this.dirtyT.clear();
    this.dirtyO.clear();
  }

  /** Sonido ambiente según lo que se ve: mar, montaña, campo o ciudad. */
  private updateAmbient() {
    const cam = this.cameras.main;
    const v = cam.worldView;
    const w = this.world;
    let n = 0, sea = 0, wind = 0, birds = 0;
    for (let sy = 0; sy < 12; sy++) {
      for (let sx = 0; sx < 16; sx++) {
        const cx = Math.floor((v.x + ((sx + 0.5) * v.width) / 16) / T), cy = Math.floor((v.y + ((sy + 0.5) * v.height) / 12) / T);
        if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) continue;
        const t = w.terrain[cy * MAP_W + cx];
        n++;
        if (isWater(t) && t !== Terrain.River) sea++;
        else if (t === Terrain.Mountain || t === Terrain.Snow || t === Terrain.Hill) wind++;
        else if (t === Terrain.Forest || t === Terrain.Plains || t === Terrain.WoodedHills || t === Terrain.River || t === Terrain.Marsh) birds++;
      }
    }
    if (!n) return ambient.setMix({ sea: 0, wind: 0, birds: 0, town: 0 });
    // Pueblos a la vista, más cuanto más grandes y más cerca.
    let town = 0;
    for (const [id, a] of w.areas) {
      const p = w.provinces.get(id);
      if (!p || a.anchor < 0) continue;
      const x = (a.anchor % MAP_W) * T, y = Math.floor(a.anchor / MAP_W) * T;
      if (x < v.x || y < v.y || x > v.x + v.width || y > v.y + v.height) continue;
      town += (settlementTier(p.population) + 1) / 5;
    }
    const near = Math.min(1, Math.max(0, (cam.zoom - 0.5) / 1.5));
    ambient.setMix({
      sea: Math.min(1, (sea / n) * 1.4) * 0.9,
      wind: Math.min(1, (wind / n) * 2) * 0.8,
      birds: Math.min(1, (birds / n) * 1.3) * near,
      town: Math.min(1, town / 6) * near * 0.8,
    });
  }

  // --- dibujo ---

  private chunkOf(i: number): { k: number; x: number; y: number } {
    const cx = i % MAP_W, cy = Math.floor(i / MAP_W);
    const k = Math.floor(cy / CHUNK) * CW + Math.floor(cx / CHUNK);
    return { k, x: (cx % CHUNK) * T, y: (cy % CHUNK) * T };
  }

  private redrawAll() {
    for (let i = 0; i < MAP_CELLS; i++) this.drawTerrain(i);
    for (let k = 0; k < CW * CH; k++) this.dirtyT.add(k);
    this.redrawOverlay();
  }

  private redrawOverlay() {
    for (const c of this.octx) c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    for (let i = 0; i < MAP_CELLS; i++) this.drawOverlay(i, false);
    for (let k = 0; k < CW * CH; k++) this.dirtyO.add(k);
    this.scheduleLabels();
  }

  private redrawCells(cells: number[]) {
    const touched = new Set<number>();
    for (const c of cells) {
      // El terreno de una casilla depende de sus vecinas (costa, cauce del río).
      for (const n of [c, c - 1, c + 1, c - MAP_W, c + MAP_W]) {
        if (n < 0 || n >= MAP_CELLS) continue;
        if (Math.abs((n % MAP_W) - (c % MAP_W)) > 1) continue;
        touched.add(n);
      }
    }
    for (const c of touched) {
      this.drawTerrain(c);
      this.drawOverlay(c, true);
    }
    this.scheduleLabels();
  }

  private drawTerrain(i: number) {
    const { k, x, y } = this.chunkOf(i);
    const ctx = this.tctx[k];
    this.dirtyT.add(k);
    const w = this.world;
    const t = w.terrain[i];
    const cx = i % MAP_W;
    const nb = [cx > 0 ? i - 1 : -1, cx < MAP_W - 1 ? i + 1 : -1, i >= MAP_W ? i - MAP_W : -1, i < MAP_CELLS - MAP_W ? i + MAP_W : -1];
    const r = hash(i);

    if (isWater(t)) {
      const deep = t === Terrain.Sea;
      ctx.fillStyle = deep ? WATER_DEEP : WATER_SHALLOW;
      ctx.fillRect(x, y, T, T);
      ctx.fillStyle = WATER_LINE;
      if (deep) {
        // Rayado de mar abierto.
        if (r < 0.3) ctx.fillRect(x + Math.floor(r * 30) % 10, y + 7, 5, 1);
      } else {
        // Ondas paralelas a la costa.
        ctx.fillRect(x, y + 4, T, 1);
        ctx.fillRect(x, y + 11, T, 1);
      }
      return;
    }

    ctx.fillStyle = shade(LAND[t] ?? '#dccf9e', 0.97 + r * 0.06);
    ctx.fillRect(x, y, T, T);

    switch (t) {
      case Terrain.Mountain:
        this.peak(ctx, x, y, r, false);
        break;
      case Terrain.Snow:
        if (r < 0.35) this.peak(ctx, x, y, r, true);
        else if (r < 0.6) { ctx.fillStyle = '#b9c3c8'; ctx.fillRect(x + 4, y + 9, 3, 1); ctx.fillRect(x + 10, y + 5, 2, 1); }
        break;
      case Terrain.Hill:
        this.mound(ctx, x, y, r);
        break;
      case Terrain.WoodedHills:
        this.mound(ctx, x, y, r);
        this.tree(ctx, x + 9, y + 2, r);
        break;
      case Terrain.Forest:
        this.tree(ctx, x + 1, y + 3, r);
        this.tree(ctx, x + 8, y + 1, hash(i, 1));
        if (r > 0.5) this.tree(ctx, x + 5, y + 8, hash(i, 2));
        break;
      case Terrain.Marsh:
        ctx.fillStyle = WATER_SHALLOW;
        ctx.fillRect(x + 2, y + 11, 6, 1);
        ctx.fillRect(x + 9, y + 6, 5, 1);
        ctx.fillStyle = '#5d7a3e';
        for (const [tx, ty] of [[3, 7], [5, 6], [11, 2], [12, 3]]) ctx.fillRect(x + tx, y + ty, 1, 4);
        break;
      case Terrain.Desert:
        if (r < 0.55) {
          ctx.fillStyle = '#c9ad6c';
          ctx.fillRect(x + 2, y + 10, 5, 1); ctx.fillRect(x + 7, y + 9, 2, 1);
          ctx.fillRect(x + 8, y + 4, 4, 1); ctx.fillRect(x + 12, y + 3, 2, 1);
        }
        break;
      case Terrain.Plains:
        if (r < 0.25) { ctx.fillStyle = '#a9a56a'; ctx.fillRect(x + 3 + Math.floor(r * 36), y + 9, 1, 2); ctx.fillRect(x + 5 + Math.floor(r * 36), y + 10, 1, 1); }
        break;
      case Terrain.River: {
        // Cauce que se une con los ríos vecinos y con el agua.
        ctx.fillStyle = RIVER;
        ctx.fillRect(x + 6, y + 6, 4, 4);
        const joins = [
          [nb[0], x, y + 6, 7, 4], [nb[1], x + 9, y + 6, 7, 4],
          [nb[2], x + 6, y, 4, 7], [nb[3], x + 6, y + 9, 4, 7],
        ] as const;
        for (const [n, bx, by, bw, bh] of joins) {
          if (n >= 0 && (w.terrain[n] === Terrain.River || isWater(w.terrain[n]))) ctx.fillRect(bx, by, bw, bh);
        }
        break;
      }
    }

    // Línea de costa: tinta en los lados que dan al agua.
    ctx.fillStyle = INK;
    if (nb[0] >= 0 && isWater(w.terrain[nb[0]])) ctx.fillRect(x, y, 2, T);
    if (nb[1] >= 0 && isWater(w.terrain[nb[1]])) ctx.fillRect(x + T - 2, y, 2, T);
    if (nb[2] >= 0 && isWater(w.terrain[nb[2]])) ctx.fillRect(x, y, T, 2);
    if (nb[3] >= 0 && isWater(w.terrain[nb[3]])) ctx.fillRect(x, y + T - 2, T, 2);

    // Ríos en los bordes y caminos.
    const e = w.edges;
    ctx.fillStyle = RIVER;
    if (hasEdge(e, EDGE_RIVER, edgeId(i, 0))) ctx.fillRect(x + T - 2, y, 2, T);
    if (hasEdge(e, EDGE_RIVER, edgeId(i, 1))) ctx.fillRect(x, y + T - 2, T, 2);
    if (nb[0] >= 0 && hasEdge(e, EDGE_RIVER, edgeId(nb[0], 0))) ctx.fillRect(x, y, 2, T);
    if (nb[2] >= 0 && hasEdge(e, EDGE_RIVER, edgeId(nb[2], 1))) ctx.fillRect(x, y, T, 2);
    // Los caminos los dibuja MapDetail encima (con jerarquía y siempre visibles).
  }

  /** Pico de montaña en pixel art: cara iluminada a la izquierda, sombra a la derecha. */
  private peak(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, snowy: boolean) {
    const h = 9 + Math.floor(r * 4);
    const top = y + 14 - h;
    const mid = x + 7 + Math.floor(r * 3) - 1;
    for (let row = 0; row < h; row++) {
      const half = Math.floor((row * 7) / h);
      ctx.fillStyle = snowy ? '#ffffff' : '#ece0c4';
      ctx.fillRect(mid - half, top + row, half + 1, 1);
      ctx.fillStyle = snowy ? '#c9d2d6' : '#a88f6c';
      ctx.fillRect(mid + 1, top + row, half, 1);
      ctx.fillStyle = INK;
      ctx.fillRect(mid - half - 1, top + row, 1, 1);
      ctx.fillRect(mid + half + 1, top + row, 1, 1);
    }
    ctx.fillRect(mid, top - 1, 1, 1);
    if (!snowy && r > 0.5) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mid - 1, top, 2, 2);
    }
  }

  private mound(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    const ox = x + 1 + Math.floor(r * 3);
    const rows: [number, number][] = [[4, 4], [2, 8], [1, 10], [0, 12]];
    rows.forEach(([dx, w], k) => {
      ctx.fillStyle = INK_SOFT;
      ctx.fillRect(ox + dx - 1, y + 8 + k, 1, 1);
      ctx.fillRect(ox + dx + w, y + 8 + k, 1, 1);
      ctx.fillStyle = '#e6d6aa';
      ctx.fillRect(ox + dx, y + 8 + k, Math.ceil(w / 2), 1);
      ctx.fillStyle = '#b39b6b';
      ctx.fillRect(ox + dx + Math.ceil(w / 2), y + 8 + k, Math.floor(w / 2), 1);
    });
    ctx.fillStyle = INK_SOFT;
    ctx.fillRect(ox + 4, y + 7, 4, 1);
  }

  private tree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
    const g = r > 0.5 ? '#5d7a3e' : '#4f6b35';
    ctx.fillStyle = INK;
    ctx.fillRect(x + 3, y + 6, 1, 2);
    ctx.fillStyle = g;
    ctx.fillRect(x + 1, y + 1, 5, 4);
    ctx.fillRect(x + 2, y, 3, 6);
    ctx.fillStyle = '#86a05a';
    ctx.fillRect(x + 2, y + 1, 2, 2);
    ctx.fillStyle = 'rgba(40,52,24,0.6)';
    ctx.fillRect(x + 5, y + 2, 1, 3);
  }

  private drawOverlay(i: number, clear: boolean) {
    const { k, x, y } = this.chunkOf(i);
    const ctx = this.octx[k];
    this.dirtyO.add(k);
    const w = this.world;
    if (clear) ctx.clearRect(x, y, T, T);
    const pid = w.provinceMap[i];
    if (!pid) {
      const z = w.zoneMap[i];
      if (!z) return;
      const viewer = this.ctrl.viewerCountry?.() ?? null;
      if (viewer !== null && w.meta.started && !(w.explored[viewer] ?? []).includes(z)) {
        // Mar sin explorar: niebla con un rayado suave.
        ctx.fillStyle = 'rgba(40,46,52,0.62)';
        ctx.fillRect(x, y, T, T);
        if ((i * 7) % 5 === 0) {
          ctx.fillStyle = 'rgba(200,210,215,0.18)';
          ctx.fillRect(x + 3, y + 6, 8, 1);
        }
        return;
      }
      const cxz = i % MAP_W;
      ctx.fillStyle = 'rgba(230,240,245,0.5)';
      const nr = cxz < MAP_W - 1 ? w.zoneMap[i + 1] : z;
      const nd = i < MAP_CELLS - MAP_W ? w.zoneMap[i + MAP_W] : z;
      if (nr && nr !== z) for (let k = 0; k < T; k += 4) ctx.fillRect(x + T - 1, y + k, 1, 2);
      if (nd && nd !== z) for (let k = 0; k < T; k += 4) ctx.fillRect(x + k, y + T - 1, 2, 1);
      return;
    }
    const prov = w.provinces.get(pid);
    // Historia: el dueño de la provincia aquel año.
    const hist = w.history;
    const histOwner = hist ? (hist.owners.find((o) => o[0] === pid)?.[1] ?? null) : undefined;
    const histCountry = hist && histOwner !== null && histOwner !== undefined ? hist.countries.find((c) => c.id === histOwner) : undefined;
    const country = hist ? (histCountry ? ({ id: histCountry.id, color: histCountry.color } as unknown as ReturnType<typeof w.countryOfCell>) : undefined) : w.countryOfCell(i);
    const highlight = hist ? null : (this.ctrl.highlightCountry?.() ?? null);

    // Relleno según el modo de mapa.
    let fill: string | null = null;
    switch (this.mode) {
      case 'political':
        if (country) fill = rgba(country.color, highlight !== null && country.id === highlight ? 0.45 : 0.3);
        break;
      case 'population':
        if (prov) fill = heat(Math.log10(Math.max(1, prov.population)) / 5.5 - 0.4, true);
        break;
      case 'happiness':
        if (prov) fill = heat(prov.happiness / 100);
        break;
      case 'culture': {
        const c = CULTURES.find((c) => c.id === prov?.culture);
        if (c) fill = rgba(c.color, 0.45);
        break;
      }
      case 'religion': {
        const c = RELIGIONS.find((c) => c.id === prov?.religion);
        if (c) fill = rgba(c.color, 0.45);
        break;
      }
      case 'goods': {
        const g = w.goods.get(pid);
        if (g) fill = rgba(GOODS[g].color, 0.45);
        break;
      }
      case 'revolt':
        if (prov && prov.countryId !== null) fill = heat(1 - Math.min(1, revoltRisk(prov).revolt * 2));
        break;
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, T, T);
    }
    if (this.mode === 'political' && highlight !== null && country?.id !== highlight) {
      ctx.fillStyle = 'rgba(40,30,20,0.28)';
      ctx.fillRect(x, y, T, T);
    }
    // Clima del año en el reino: sequía, invierno crudo, lluvias o bonanza.
    if (!hist && this.mode === 'political' && country) {
      const wx = w.weatherOf(country.id);
      const tint = wx === 'sequia' ? 'rgba(220,140,50,0.16)' : wx === 'invierno' ? 'rgba(235,242,250,0.28)' : wx === 'lluvias' ? 'rgba(80,100,130,0.14)' : wx === 'bonanza' ? 'rgba(240,200,80,0.12)' : null;
      if (tint) {
        ctx.fillStyle = tint;
        ctx.fillRect(x, y, T, T);
      }
    }
    // Niebla de guerra: lo que este rey no ve.
    if (!hist && w.visible && !w.visible.has(pid) && !this.ctrl.gmMode?.()) {
      ctx.fillStyle = 'rgba(46,40,36,0.45)';
      ctx.fillRect(x, y, T, T);
      if ((i * 7 + Math.floor(i / MAP_W)) % 5 === 0) {
        ctx.fillStyle = 'rgba(210,205,195,0.16)';
        ctx.fillRect(x + 2, y + 7, 10, 1);
      }
    }

    // Bordes: país en línea continua, provincia en discontinua. Cada casilla
    // dibuja su mitad hacia dentro.
    const cx = i % MAP_W, cy = Math.floor(i / MAP_W);
    const sides: [number, number, number, boolean][] = [
      [cx > 0 ? i - 1 : -1, x, y, true],
      [cx < MAP_W - 1 ? i + 1 : -1, x + T - 1, y, true],
      [cy > 0 ? i - MAP_W : -1, x, y, false],
      [cy < MAP_H - 1 ? i + MAP_W : -1, x, y + T - 1, false],
    ];
    for (const [n, bx, by, vertical] of sides) {
      const np = n >= 0 ? w.provinceMap[n] : 0;
      if (np === pid) continue;
      const nc = n >= 0 ? w.countryOfCell(n) : undefined;
      const countryEdge = (country?.id ?? 0) !== (nc?.id ?? 0);
      if (countryEdge && country) {
        const mine = highlight !== null && country.id === highlight;
        ctx.fillStyle = mine ? '#c9921e' : shade(country.color, 0.5);
        const off = vertical ? (bx === x ? 0 : -1) : by === y ? 0 : -1;
        if (vertical) ctx.fillRect(bx + off, by, 2, T);
        else ctx.fillRect(bx, by + off, T, 2);
      } else if (np !== 0) {
        // Provincia: línea discontinua (2 px sí, 2 px no).
        ctx.fillStyle = INK_SOFT;
        for (let s = 0; s < T; s += 4) {
          if (vertical) ctx.fillRect(bx, by + s, 1, 2);
          else ctx.fillRect(bx + s, by, 2, 1);
        }
      }
    }
  }

  /** Icono de asentamiento en el centro de cada provincia según su población. */
  private drawSettlements() {
    const w = this.world;
    for (const [id, area] of w.areas) {
      const p = w.provinces.get(id);
      if (!p || area.anchor < 0) continue;
      const { k, x, y } = this.chunkOf(area.anchor);
      const ctx = this.octx[k];
      this.dirtyO.add(k);
      const country = w.countryOfProvince(p);
      const capital = country?.capital === id;
      this.settlement(ctx, x, y, settlementTier(p.population), capital, p.buildings.walls >= 1, country?.color ?? '#7a1f2b');
    }
  }

  private settlement(ctx: CanvasRenderingContext2D, x: number, y: number, tier: number, capital: boolean, walled: boolean, flag: string) {
    const house = (hx: number, hy: number, roof = '#a0412d') => {
      ctx.fillStyle = INK;
      ctx.fillRect(x + hx - 1, y + hy - 1, 6, 6);
      ctx.fillStyle = '#efe4c8';
      ctx.fillRect(x + hx, y + hy + 2, 4, 3);
      ctx.fillStyle = roof;
      ctx.fillRect(x + hx, y + hy, 4, 2);
    };
    if (capital) {
      // Castillo con estandarte del país.
      ctx.fillStyle = INK;
      ctx.fillRect(x + 1, y + 5, 14, 11);
      ctx.fillStyle = '#e9ddc0';
      ctx.fillRect(x + 2, y + 7, 12, 8);
      ctx.fillRect(x + 2, y + 6, 2, 1); ctx.fillRect(x + 6, y + 6, 4, 1); ctx.fillRect(x + 12, y + 6, 2, 1);
      ctx.fillStyle = INK;
      ctx.fillRect(x + 7, y + 11, 2, 4);
      ctx.fillRect(x + 7, y, 1, 6);
      ctx.fillStyle = flag;
      ctx.fillRect(x + 8, y, 5, 3);
      return;
    }
    if (walled || tier >= 3) {
      ctx.fillStyle = INK;
      ctx.strokeStyle = INK;
      ctx.fillRect(x + 1, y + 3, 14, 12);
      ctx.fillStyle = '#d8c9a0';
      ctx.fillRect(x + 2, y + 4, 12, 10);
    }
    switch (tier) {
      case 0: house(6, 6); break;
      case 1: house(3, 7); house(9, 5, '#7a3a24'); break;
      case 2: house(2, 8); house(9, 8, '#7a3a24'); house(6, 3); break;
      default:
        house(2, 8); house(9, 8, '#7a3a24'); house(3, 3, '#7a3a24'); house(9, 3);
        if (tier >= 4) { ctx.fillStyle = INK; ctx.fillRect(x + 7, y, 2, 4); }
    }
  }

  // --- rótulos, marco y rosa de los vientos ---

  private scheduleLabels() {
    // Las etiquetas se recalculan como mucho cada 300 ms (al pintar se llama mucho).
    if (this.labelTimer) return;
    this.labelTimer = this.time.delayedCall(300, () => {
      this.labelTimer = null;
      this.buildLabels();
    });
  }

  private buildLabels() {
    for (const l of this.labels) l.destroy();
    for (const l of this.provinceLabels) l.destroy();
    for (const r of this.rulers) {
      this.tweens.killTweensOf(r);
      r.destroy();
    }
    this.labels = [];
    this.provinceLabels = [];
    this.rulers = [];
    const w = this.world;

    // Retrato pequeño del rey sobre su capital, respirando.
    for (const c of w.countries.values()) {
      // El retrato va donde está el rey (en su capital si no ha viajado).
      const at = c.ruler?.king?.location || c.capital;
      if (!c.ruler || !at) continue;
      const area = w.areas.get(at);
      if (!area) continue;
      const key = `ruler-${c.id}`;
      if (this.textures.exists(key)) this.textures.remove(key);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      canvas.getContext('2d')!.putImageData(avatarImageData(c.ruler.avatar), 0, 0);
      this.textures.addCanvas(key, canvas);
      const x = (area.anchor % MAP_W) * T + T / 2;
      const y = Math.floor(area.anchor / MAP_W) * T - 4;
      const img = this.add.image(x, y, key).setOrigin(0.5, 1).setScale(0.75).setDepth(8);
      this.tweens.add({ targets: img, y: y - 3, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: Math.random() * 900 });
      this.rulers.push(img);
    }
    // Países: en el centro de masas de sus casillas, tamaño según su extensión.
    const acc = new Map<number, { sx: number; sy: number; n: number }>();
    for (const [id, area] of w.areas) {
      const c = w.countryOfProvince(w.provinces.get(id));
      if (!c) continue;
      const a = acc.get(c.id) ?? { sx: 0, sy: 0, n: 0 };
      a.sx += (area.anchor % MAP_W) * area.cells;
      a.sy += Math.floor(area.anchor / MAP_W) * area.cells;
      a.n += area.cells;
      acc.set(c.id, a);
    }
    // Se crean a un tamaño base; layoutLabels() los escala según el zoom y
    // oculta los que se tapan entre sí.
    for (const [cid, a] of [...acc].sort((x, y) => y[1].n - x[1].n)) {
      const c = w.countries.get(cid)!;
      const t = this.add
        .text((a.sx / a.n) * T, (a.sy / a.n) * T, c.name.toUpperCase(), {
          fontFamily: '"IM Fell English SC", Georgia, serif',
          fontSize: '40px',
          color: shade(c.color, 0.45),
          stroke: '#efe4c8',
          strokeThickness: 5,
        })
        .setOrigin(0.5)
        .setLetterSpacing(6)
        .setDepth(8)
        .setData('weight', Math.sqrt(a.n));
      this.labels.push(t);
    }
    const byPop = [...w.areas].sort((x, y) => (w.provinces.get(y[0])?.population ?? 0) - (w.provinces.get(x[0])?.population ?? 0));
    for (const [id, area] of byPop) {
      const p = w.provinces.get(id);
      if (!p || area.anchor < 0) continue;
      const t = this.add
        .text((area.anchor % MAP_W) * T + T / 2, Math.floor(area.anchor / MAP_W) * T + T + 2, p.name, {
          fontFamily: '"IM Fell English SC", Georgia, serif',
          fontSize: '13px',
          color: '#3b2c1e',
          stroke: '#efe4c8',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 0)
        .setDepth(7);
      this.provinceLabels.push(t);
    }
    for (const l of this.seaLabels) l.destroy();
    this.seaLabels = [];
    for (const z of w.zones.values()) {
      const t = this.add
        .text((z.anchor % MAP_W) * T, Math.floor(z.anchor / MAP_W) * T - 14, z.name, {
          fontFamily: '"IM Fell English SC", Georgia, serif',
          fontSize: '16px',
          fontStyle: 'italic',
          color: '#2e4f66',
          stroke: '#b8cdd6',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setAlpha(0.85)
        .setDepth(7);
      this.seaLabels.push(t);
    }
    this.layoutZoom = -1;
    this.layoutLabels();
  }

  /**
   * Tamaño de los rótulos según el zoom y reparto sin solapes: primero los
   * países (de mayor a menor), luego las provincias (de más a menos pobladas);
   * el que choca con uno ya colocado se oculta.
   */
  private layoutLabels() {
    const z = this.cameras.main.zoom;
    if (z === this.layoutZoom) return;
    this.layoutZoom = z;
    const placed: Phaser.Geom.Rectangle[] = [];
    const pad = 4 / z;
    const fits = (t: Phaser.GameObjects.Text) => {
      const r = t.getBounds();
      r.setTo(r.x - pad, r.y - pad, r.width + pad * 2, r.height + pad * 2);
      if (placed.some((o) => Phaser.Geom.Intersects.RectangleToRectangle(o, r))) return false;
      placed.push(r);
      return true;
    };
    for (const l of this.labels) {
      // Tamaño en pantalla: crece con el zoom y con el país, entre 12 y 40 px.
      // Si choca con otro, se prueba más pequeño antes de ocultarlo.
      const px = Phaser.Math.Clamp((l.getData('weight') as number) * 2.2 * z, 12, 40);
      l.setAlpha(z < 0.6 ? 0.9 : 0.7);
      let shown = false;
      for (const f of [1, 0.8, 0.6]) {
        const size = Math.max(12, px * f);
        l.setScale(size / (40 * z));
        if (fits(l)) { shown = true; break; }
        if (size === 12) break;
      }
      l.setVisible(shown);
    }
    // Mares: desde un zoom medio, a 11–15 px.
    const spx = Phaser.Math.Clamp(14 * z, 11, 15);
    for (const l of this.seaLabels) {
      l.setScale(spx / (16 * z));
      l.setVisible(z >= 0.35 && fits(l));
    }
    // Provincias: solo desde cierto zoom, a 10–16 px en pantalla.
    const ppx = Phaser.Math.Clamp(13 * z, 10, 16);
    const showProvinces = z >= 0.6;
    for (const l of this.provinceLabels) {
      l.setScale(ppx / (13 * z));
      l.setVisible(showProvinces && fits(l));
    }
  }

  /** Marco de pergamino con escala ajedrezada y cartela con el título. */
  private drawFrame() {
    const W = MAP_W * T, H = MAP_H * T;
    const g = this.add.graphics().setDepth(-1);
    g.fillStyle(0xe6d7b0, 1);
    g.fillRect(-FRAME, -FRAME, W + FRAME * 2, H + FRAME * 2);
    g.lineStyle(4, 0x4a3a2a, 1);
    g.strokeRect(-FRAME + 6, -FRAME + 6, W + FRAME * 2 - 12, H + FRAME * 2 - 12);
    g.lineStyle(2, 0x4a3a2a, 1);
    g.strokeRect(-4, -4, W + 8, H + 8);
    // Escala ajedrezada en el marco.
    const step = 64;
    for (let s = 0, n = 0; s < W; s += step, n++) {
      g.fillStyle(n % 2 ? 0x4a3a2a : 0xe6d7b0, 1);
      g.fillRect(s, -16, step, 8);
      g.fillRect(s, H + 8, step, 8);
    }
    for (let s = 0, n = 0; s < H; s += step, n++) {
      g.fillStyle(n % 2 ? 0x4a3a2a : 0xe6d7b0, 1);
      g.fillRect(-16, s, 8, step);
      g.fillRect(W + 8, s, 8, step);
    }
    // Cartela del título (arriba a la izquierda, sobre el mar).
    const cx = 64, cy = 48, cw = 520, ch = 120;
    const c = this.add.graphics().setDepth(9);
    c.fillStyle(0xefe4c8, 0.95);
    c.fillRect(cx, cy, cw, ch);
    c.lineStyle(4, 0x4a3a2a, 1);
    c.strokeRect(cx, cy, cw, ch);
    c.lineStyle(2, 0x4a3a2a, 1);
    c.strokeRect(cx + 8, cy + 8, cw - 16, ch - 16);
    for (const [dx, dy] of [[0, 0], [cw, 0], [0, ch], [cw, ch]]) {
      c.fillStyle(0xa8761c, 1);
      c.fillRect(cx + dx - 10, cy + dy - 10, 20, 20);
      c.lineStyle(2, 0x4a3a2a, 1);
      c.strokeRect(cx + dx - 10, cy + dy - 10, 20, 20);
    }
    this.add
      .text(cx + cw / 2, cy + ch / 2 - 10, 'RISK BAROQUE', {
        fontFamily: '"IM Fell English SC", Georgia, serif',
        fontSize: '52px',
        color: '#4a3a2a',
      })
      .setOrigin(0.5)
      .setLetterSpacing(8)
      .setDepth(9);
    this.add
      .text(cx + cw / 2, cy + ch - 30, 'Mapa del mundo conocido', {
        fontFamily: '"IM Fell English SC", Georgia, serif',
        fontSize: '22px',
        color: '#6d5a44',
      })
      .setOrigin(0.5)
      .setDepth(9);
  }

  /** Rosa de los vientos en pixel art (abajo a la izquierda). */
  private drawCompass() {
    const W = MAP_W * T, H = MAP_H * T;
    void W;
    const ox = 220, oy = H - 220;
    const g = this.add.graphics().setDepth(9);
    const P = 6; // tamaño de "píxel"
    g.lineStyle(3, 0x4a3a2a, 0.9);
    g.strokeCircle(ox, oy, 26 * P / 2);
    g.lineStyle(1, 0x4a3a2a, 0.6);
    g.strokeCircle(ox, oy, 30 * P / 2);
    // Puntas: cada una es un rombo de píxeles, mitad clara y mitad oscura.
    const point = (dx: number, dy: number, len: number, main: boolean) => {
      for (let s = 0; s < len; s++) {
        const half = Math.max(0, Math.floor((len - s) / 3));
        for (let o = -half; o <= half; o++) {
          const px = ox + (dx * s + (dy !== 0 ? o : 0)) * P;
          const py = oy + (dy * s + (dx !== 0 ? o : 0)) * P;
          const dark = o > 0 || (o === 0 && s % 2 === 0);
          g.fillStyle(dark ? 0x4a3a2a : main ? 0xc9921e : 0xefe4c8, 1);
          g.fillRect(px - P / 2, py - P / 2, P, P);
        }
      }
    };
    point(0, -1, 12, true);
    point(0, 1, 12, false);
    point(1, 0, 12, false);
    point(-1, 0, 12, false);
    g.fillStyle(0x4a3a2a, 1);
    g.fillRect(ox - P, oy - P, P * 2, P * 2);
    this.add
      .text(ox, oy - 12 * P - 22, 'N', { fontFamily: '"IM Fell English SC", Georgia, serif', fontSize: '40px', color: '#4a3a2a' })
      .setOrigin(0.5)
      .setDepth(9);
  }
}
