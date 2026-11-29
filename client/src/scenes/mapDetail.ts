// Detalle del mapa: caminos con jerarquía, una capa de pixel art a más
// resolución que aparece al acercar (árboles, montañas con relieve, ríos con
// meandros, pueblos con sus casas, campos, molinos, castillos, puertos,
// monasterios, ruinas y minas) y vida animada (gente, carretas, jinetes,
// rebaños, labriegos y barcas).
//
// La capa de detalle se pinta por trozos de 16×16 casillas solo cuando se ven
// y se guardan unos pocos (los más recientes), para que vaya fluido en móvil.
import Phaser from 'phaser';
import {
  EDGE_RIVER,
  EDGE_ROAD,
  edgeId,
  hasEdge,
  isWater,
  MAP_CELLS,
  MAP_H,
  MAP_W,
  settlementTier,
  Terrain,
  TILE_PX as T,
} from '@risk/shared';
import type { WorldModel } from '../world';

/** Píxeles de detalle por píxel del mapa base. */
const S = 3;
/** Casillas por lado de cada trozo de detalle. */
const DC = 16;
const C = T * S; // 48 px de detalle por casilla
const DCW = Math.ceil(MAP_W / DC);
const DCH = Math.ceil(MAP_H / DC);
/** A partir de este zoom se ve la capa de detalle. */
export const DETAIL_ZOOM = 1.5;
/** A partir de este zoom aparece la vida animada. */
const LIFE_ZOOM = 1.25;

const INK = '#4a3a2a';

function hash(i: number, salt = 0): number {
  let h = Math.imul(i ^ (0x9e3779b9 + salt * 0x632be5ab), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Generador pseudoaleatorio con semilla (cada casilla dibuja siempre igual). */
function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.min(255, Math.max(0, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

const GROUND: Record<number, string> = {
  [Terrain.Plains]: '#d9cf98',
  [Terrain.Forest]: '#c4c78a',
  [Terrain.Hill]: '#d4c08e',
  [Terrain.Mountain]: '#cdb994',
  [Terrain.Desert]: '#ecd9a2',
  [Terrain.River]: '#d3cf98',
  [Terrain.Marsh]: '#bfc59b',
  [Terrain.Snow]: '#f1efe6',
  [Terrain.WoodedHills]: '#c9c58c',
  [Terrain.Coast]: '#e3d6a2',
};

type Poi = 'field' | 'mill' | 'pasture' | 'castle' | 'monastery' | 'ruin' | 'mine' | 'dock';

/** Vecinas por camino de una casilla (los caminos unen centros de casillas). */
function roadNeighbors(edges: Uint8Array, i: number): number[] {
  const out: number[] = [];
  const x = i % MAP_W;
  if (x < MAP_W - 1 && hasEdge(edges, EDGE_ROAD, edgeId(i, 0))) out.push(i + 1);
  if (i + MAP_W < MAP_CELLS && hasEdge(edges, EDGE_ROAD, edgeId(i, 1))) out.push(i + MAP_W);
  if (x > 0 && hasEdge(edges, EDGE_ROAD, edgeId(i - 1, 0))) out.push(i - 1);
  if (i >= MAP_W && hasEdge(edges, EDGE_ROAD, edgeId(i - MAP_W, 1))) out.push(i - MAP_W);
  return out;
}

function edgeOf(a: number, b: number): number {
  if (b === a + 1) return edgeId(a, 0);
  if (a === b + 1) return edgeId(b, 0);
  if (b === a + MAP_W) return edgeId(a, 1);
  return edgeId(b, 1);
}

interface Agent {
  kind: 'walker' | 'cart' | 'rider' | 'wagon' | 'sheep' | 'cow' | 'farmer' | 'boat';
  sprite: Phaser.GameObjects.Image;
  /** Por camino: de `a` a `b`. Los que pastan o reman se mueven en torno a `home`. */
  a: number;
  b: number;
  prev: number;
  t: number;
  speed: number;
  home: number;
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  phase: number;
}

export class MapDetail {
  /** Rango de cada camino (por id de borde): 1 senda, 2 camino real. */
  roadRank = new Uint8Array(MAP_CELLS * 2);
  private pois = new Map<number, Poi>();
  /** Posición suavizada de cada casilla de camino (para que no vayan en escalera). */
  private nodeX = new Float32Array(MAP_CELLS);
  private nodeY = new Float32Array(MAP_CELLS);
  private roadCells: number[] = [];
  private chunks = new Map<number, { img: Phaser.GameObjects.Image; used: number }>();
  private queue: number[] = [];
  private roads: Phaser.GameObjects.Graphics;
  private roadsZoom = -1;
  private settlements: Phaser.GameObjects.Image[] = [];
  private agents: Agent[] = [];
  private lifeTimer = 0;
  private frame = 0;
  private detailOn = false;
  private maxChunks: number;

  constructor(
    private scene: Phaser.Scene,
    private world: WorldModel,
    private settlementIcon: (ctx: CanvasRenderingContext2D, tier: number, capital: boolean, walled: boolean, flag: string) => void,
  ) {
    this.roads = scene.add.graphics().setDepth(2);
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.maxChunks = small ? 14 : 28;
    this.makeAgentTextures();
    this.rebuild();
  }

  destroy() {
    for (const c of this.chunks.values()) c.img.destroy();
    for (const k of [...this.chunks.keys()]) this.scene.textures.remove(`det-${k}`);
    this.chunks.clear();
    for (const a of this.agents) a.sprite.destroy();
    this.agents = [];
  }

  /** Recalcula caminos, lugares y pueblos (al cargar o cambiar el mundo). */
  rebuild() {
    this.computeRoadRanks();
    this.computePois();
    this.drawRoads(true);
    this.drawSettlementIcons();
    this.invalidateAll();
    for (const a of this.agents) a.sprite.destroy();
    this.agents = [];
  }

  invalidateAll() {
    for (const [k, c] of this.chunks) {
      c.img.destroy();
      this.scene.textures.remove(`det-${k}`);
    }
    this.chunks.clear();
  }

  /** Se ha pintado en estas casillas (editor): caminos, lugares y trozos afectados. */
  cellsChanged(cells: number[]) {
    this.computeRoadRanks();
    this.computePois();
    this.drawRoads(true);
    this.drawSettlementIcons();
    this.invalidateCells(cells);
  }

  /** Se rehacen los trozos de detalle de estas casillas. */
  invalidateCells(cells: number[]) {
    const ks = new Set<number>();
    for (const c of cells) {
      const x = c % MAP_W, y = Math.floor(c / MAP_W);
      for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const cx = Math.floor((x + dx) / DC), cy = Math.floor((y + dy) / DC);
        if (cx >= 0 && cy >= 0 && cx < DCW && cy < DCH) ks.add(cy * DCW + cx);
      }
    }
    for (const k of ks) {
      const c = this.chunks.get(k);
      if (!c) continue;
      c.img.destroy();
      this.scene.textures.remove(`det-${k}`);
      this.chunks.delete(k);
    }
  }

  // --- caminos ---

  private computeRoadRanks() {
    const { edges, areas, provinces, countries } = this.world;
    this.roadRank.fill(0);
    this.roadCells = [];
    this.nodeX.fill(0);
    this.nodeY.fill(0);
    for (let i = 0; i < MAP_CELLS; i++) {
      const ns = roadNeighbors(edges, i);
      if (ns.length) this.roadCells.push(i);
      for (const j of ns) this.roadRank[edgeOf(i, j)] = 1;
    }
    // Caminos reales: los que unen cada ciudad grande o capital con sus tres
    // vecinas grandes más cercanas por la red de caminos.
    const capitals = new Set([...countries.values()].map((c) => c.capital));
    const majors = new Set<number>();
    for (const [id, a] of areas) {
      const p = provinces.get(id);
      if (!p || a.anchor < 0) continue;
      if (capitals.has(id) || settlementTier(p.population) >= 3) majors.add(a.anchor);
    }
    const dist = new Int32Array(MAP_CELLS).fill(-1);
    const prev = new Int32Array(MAP_CELLS);
    const touched: number[] = [];
    for (const m of majors) {
      for (const t of touched) dist[t] = -1;
      touched.length = 0;
      const q = [m];
      dist[m] = 0;
      touched.push(m);
      let found = 0;
      for (let h = 0; h < q.length && found < 2 && q.length < 6000; h++) {
        const c = q[h];
        if (c !== m && majors.has(c)) {
          found++;
          for (let p = c; p !== m; p = prev[p]) this.roadRank[edgeOf(p, prev[p])] = 2;
        }
        for (const n of roadNeighbors(edges, c)) {
          if (dist[n] >= 0) continue;
          dist[n] = dist[c] + 1;
          prev[n] = c;
          touched.push(n);
          q.push(n);
        }
      }
    }
    this.smoothRoads(majors);
  }

  /**
   * Suaviza el trazado: cada casilla de camino con dos vecinas se acerca a la
   * media de ellas (los cruces y los pueblos se quedan quietos). Así las
   * diagonales dejan de ir en escalera.
   */
  private smoothRoads(fixed: Set<number>) {
    const { edges, areas } = this.world;
    const anchors = new Set([...areas.values()].map((a) => a.anchor));
    const nbs = new Map<number, number[]>();
    for (const i of this.roadCells) {
      this.nodeX[i] = (i % MAP_W) * T + T / 2;
      this.nodeY[i] = Math.floor(i / MAP_W) * T + T / 2;
      const ns = roadNeighbors(edges, i);
      if (ns.length === 2 && !fixed.has(i) && !anchors.has(i)) nbs.set(i, ns);
    }
    const nx = new Float32Array(MAP_CELLS), ny = new Float32Array(MAP_CELLS);
    for (let it = 0; it < 4; it++) {
      for (const [i, [a, b]] of nbs) {
        nx[i] = this.nodeX[i] * 0.4 + (this.nodeX[a] + this.nodeX[b]) * 0.3;
        ny[i] = this.nodeY[i] * 0.4 + (this.nodeY[a] + this.nodeY[b]) * 0.3;
      }
      for (const i of nbs.keys()) {
        // Sin salirse de su casilla.
        const cx = (i % MAP_W) * T, cy = Math.floor(i / MAP_W) * T;
        this.nodeX[i] = Math.min(cx + T - 1, Math.max(cx + 1, nx[i]));
        this.nodeY[i] = Math.min(cy + T - 1, Math.max(cy + 1, ny[i]));
      }
    }
  }

  /** Posición (en px del mapa base) de una casilla para caminos y viajeros. */
  private node(i: number): [number, number] {
    if (this.nodeX[i] || this.nodeY[i]) return [this.nodeX[i], this.nodeY[i]];
    return [(i % MAP_W) * T + T / 2, Math.floor(i / MAP_W) * T + T / 2];
  }

  /**
   * Caminos vistos de lejos: líneas que nunca bajan de 2-3 píxeles de pantalla,
   * los reales con borde oscuro y relleno claro, las sendas finas de tierra.
   */
  private drawRoads(force = false) {
    const zoom = this.scene.cameras.main.zoom;
    const bucket = Math.round(Math.log2(zoom) * 4) / 4;
    if (!force && bucket === this.roadsZoom) return;
    this.roadsZoom = bucket;
    const g = this.roads;
    g.clear();
    const z = Math.pow(2, bucket);
    const royal = Math.max(3, 1.7 / z), path = Math.max(1.5, 0.9 / z), rim = Math.max(1.5, 1.1 / z);
    const ctr = (i: number) => this.node(i);
    const segs: [number, number, number][] = [];
    for (const i of this.roadCells) {
      const x = i % MAP_W;
      if (x < MAP_W - 1 && this.roadRank[edgeId(i, 0)]) segs.push([i, i + 1, this.roadRank[edgeId(i, 0)]]);
      if (i + MAP_W < MAP_CELLS && this.roadRank[edgeId(i, 1)]) segs.push([i, i + MAP_W, this.roadRank[edgeId(i, 1)]]);
    }
    // Sendas.
    g.lineStyle(path, 0x6e4a2a, z < 0.6 ? 0.55 : 0.8);
    for (const [a, b, r] of segs) if (r === 1) g.lineBetween(...ctr(a), ...ctr(b));
    // Caminos reales: borde oscuro, relleno de piedra y uniones redondeadas.
    g.lineStyle(royal + rim, 0x3b2a1a, 0.95);
    for (const [a, b, r] of segs) if (r === 2) g.lineBetween(...ctr(a), ...ctr(b));
    g.fillStyle(0x3b2a1a, 0.95);
    for (const i of this.roadCells) {
      const rs = roadNeighbors(this.world.edges, i).map((n) => this.roadRank[edgeOf(i, n)]);
      if (rs.includes(2)) g.fillCircle(...ctr(i), (royal + rim) / 2);
    }
    g.lineStyle(royal, 0xd2b47c, 1);
    for (const [a, b, r] of segs) if (r === 2) g.lineBetween(...ctr(a), ...ctr(b));
    g.fillStyle(0xd2b47c, 1);
    for (const i of this.roadCells) {
      const rs = roadNeighbors(this.world.edges, i).map((n) => this.roadRank[edgeOf(i, n)]);
      if (rs.includes(2)) g.fillCircle(...ctr(i), royal / 2);
    }
  }

  // --- pueblos (iconos de lejos) ---

  private drawSettlementIcons() {
    for (const s of this.settlements) s.destroy();
    this.settlements = [];
    const w = this.world;
    for (const [id, area] of w.areas) {
      const p = w.provinces.get(id);
      if (!p || area.anchor < 0) continue;
      const country = w.countryOfProvince(p);
      const capital = country?.capital === id;
      const tier = settlementTier(p.population);
      const walled = p.buildings.walls >= 1;
      const flag = country?.color ?? '#7a1f2b';
      const key = `stl-${tier}-${capital ? 1 : 0}-${walled ? 1 : 0}-${flag}`;
      if (!this.scene.textures.exists(key)) {
        const tex = this.scene.textures.createCanvas(key, T, T)!;
        this.settlementIcon(tex.getContext(), tier, capital, walled, flag);
        tex.refresh();
      }
      const x = (area.anchor % MAP_W) * T, y = Math.floor(area.anchor / MAP_W) * T;
      // Las ciudades grandes se ven algo mayores de lejos.
      const sc = 1 + tier * 0.15 + (capital ? 0.3 : 0);
      this.settlements.push(this.scene.add.image(x + T / 2, y + T / 2, key).setScale(sc).setDepth(3));
    }
  }

  // --- lugares: campos, molinos, pastos, castillos, monasterios, ruinas, minas y muelles ---

  private computePois() {
    const w = this.world;
    this.pois.clear();
    const cellsOf = new Map<number, number[]>();
    for (let i = 0; i < MAP_CELLS; i++) {
      const p = w.provinceMap[i];
      if (!p || isWater(w.terrain[i])) continue;
      if (!cellsOf.has(p)) cellsOf.set(p, []);
      cellsOf.get(p)!.push(i);
    }
    const md = (a: number, b: number) => Math.abs((a % MAP_W) - (b % MAP_W)) + Math.abs(Math.floor(a / MAP_W) - Math.floor(b / MAP_W));
    for (const [id, area] of w.areas) {
      const p = w.provinces.get(id);
      const cells = cellsOf.get(id);
      if (!p || !cells || area.anchor < 0) continue;
      const a = area.anchor;
      const tier = settlementTier(p.population);
      const near = (c: number) => md(c, a);
      // Campos alrededor del pueblo, más cuanto mayor es; algún molino entre ellos.
      let mills = 0;
      for (const c of cells) {
        const d = near(c);
        if (c === a) continue;
        const t = w.terrain[c];
        if ((t === Terrain.Plains || t === Terrain.River) && d <= 1 + (tier >> 1) + (tier >= 3 ? 1 : 0) && hash(c, 2) < 0.7 + tier * 0.08) {
          if (mills < (tier >= 1 ? 1 + (tier >> 1) : 0) && hash(c, 3) < 0.3 && t === Terrain.Plains) {
            this.pois.set(c, 'mill');
            mills++;
          } else this.pois.set(c, 'field');
        } else if ((t === Terrain.Plains || t === Terrain.Hill) && d <= 3 + tier && hash(c, 4) < 0.45) this.pois.set(c, 'pasture');
      }
      const pick = (ok: (c: number) => boolean, salt: number) => {
        const opts = cells.filter((c) => c !== a && !this.pois.has(c) && ok(c));
        return opts.length ? opts[Math.floor(hash(id, salt) * opts.length)] : -1;
      };
      const t = (c: number) => w.terrain[c];
      // Castillo: si hay fortaleza, o en algún cerro de frontera.
      if (p.buildings.walls >= 1 || hash(id, 5) < 0.22) {
        const c = pick((c) => t(c) === Terrain.Hill || t(c) === Terrain.WoodedHills, 6);
        const c2 = c >= 0 ? c : p.buildings.walls >= 1 ? pick((c) => near(c) <= 2 && t(c) !== Terrain.Mountain, 7) : -1;
        if (c2 >= 0) this.pois.set(c2, 'castle');
      }
      if (p.buildings.church || hash(id, 8) < 0.3) {
        const c = pick((c) => near(c) >= 2 && (t(c) === Terrain.Forest || t(c) === Terrain.Hill || t(c) === Terrain.WoodedHills || t(c) === Terrain.Plains), 9);
        if (c >= 0) this.pois.set(c, 'monastery');
      }
      if (hash(id, 10) < 0.25) {
        const c = pick((c) => near(c) >= 2 && t(c) !== Terrain.Marsh, 11);
        if (c >= 0) this.pois.set(c, 'ruin');
      }
      if (cells.some((c) => t(c) === Terrain.Mountain) && hash(id, 12) < 0.7) {
        const c = pick((c) => t(c) === Terrain.Hill || t(c) === Terrain.Mountain, 13);
        if (c >= 0) this.pois.set(c, 'mine');
      }
      // Muelle: en el agua más cercana al pueblo si hay puerto.
      if (p.buildings.port) {
        let best = -1, bd = Infinity;
        for (const c of cells) {
          for (const n of [c - 1, c + 1, c - MAP_W, c + MAP_W]) {
            if (n < 0 || n >= MAP_CELLS || !isWater(w.terrain[n]) || w.terrain[n] === Terrain.River) continue;
            const d = near(n);
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
        }
        if (best >= 0) this.pois.set(best, 'dock');
      }
    }
  }

  // --- capa de detalle ---

  /** Se llama en cada fotograma desde la escena. */
  update(dt: number) {
    const cam = this.scene.cameras.main;
    const z = cam.zoom;
    this.frame++;
    this.drawRoads();
    const on = z >= DETAIL_ZOOM;
    if (on !== this.detailOn) {
      this.detailOn = on;
      for (const c of this.chunks.values()) c.img.setVisible(on);
      this.roads.setVisible(!on);
    }
    // De cerca, los iconos de pueblo dejan sitio a las casas dibujadas.
    for (const s of this.settlements) s.setVisible(!on);
    if (on) {
      const v = cam.worldView;
      const x0 = Math.max(0, Math.floor(v.x / (DC * T)) - 0), x1 = Math.min(DCW - 1, Math.floor((v.x + v.width) / (DC * T)));
      const y0 = Math.max(0, Math.floor(v.y / (DC * T))), y1 = Math.min(DCH - 1, Math.floor((v.y + v.height) / (DC * T)));
      const need: number[] = [];
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) need.push(cy * DCW + cx);
      // Del centro hacia fuera.
      const mx = (v.x + v.width / 2) / (DC * T), my = (v.y + v.height / 2) / (DC * T);
      need.sort((a, b) => Math.hypot((a % DCW) + 0.5 - mx, Math.floor(a / DCW) + 0.5 - my) - Math.hypot((b % DCW) + 0.5 - mx, Math.floor(b / DCW) + 0.5 - my));
      // En pantallas pequeñas (móvil) se pinta un trozo por fotograma para no dar tirones.
      let budget = this.maxChunks < 20 ? 1 : 2;
      for (const k of need) {
        const c = this.chunks.get(k);
        if (c) c.used = this.frame;
        else if (budget-- > 0) this.renderChunk(k);
      }
      const filter = z >= 3 ? Phaser.Textures.FilterMode.NEAREST : Phaser.Textures.FilterMode.LINEAR;
      for (const [k, c] of this.chunks) if (c.used === this.frame) this.scene.textures.get(`det-${k}`).setFilter(filter);
      // Fuera los más viejos si hay demasiados.
      if (this.chunks.size > Math.max(this.maxChunks, need.length + 2)) {
        const old = [...this.chunks].filter(([, c]) => c.used !== this.frame).sort((a, b) => a[1].used - b[1].used);
        for (const [k, c] of old.slice(0, this.chunks.size - this.maxChunks)) {
          c.img.destroy();
          this.scene.textures.remove(`det-${k}`);
          this.chunks.delete(k);
        }
      }
    }
    this.updateLife(dt, z);
  }

  private renderChunk(k: number) {
    const key = `det-${k}`;
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    const ox = (k % DCW) * DC, oy = Math.floor(k / DCW) * DC;
    const wCells = Math.min(DC, MAP_W - ox), hCells = Math.min(DC, MAP_H - oy);
    const tex = this.scene.textures.createCanvas(key, wCells * C, hCells * C)!;
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    const cells: number[] = [];
    // Un borde de una casilla para que árboles y montañas sigan sin cortes.
    for (let y = oy - 1; y <= oy + hCells; y++) {
      for (let x = ox - 1; x <= ox + wCells; x++) if (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H) cells.push(y * MAP_W + x);
    }
    const P = (i: number): [number, number] => [((i % MAP_W) - ox) * C, (Math.floor(i / MAP_W) - oy) * C];
    for (const i of cells) this.ground(ctx, i, ...P(i));
    for (const i of cells) this.waterWays(ctx, i, ...P(i));
    this.roadsChunk(ctx, cells, ox, oy);
    // Objetos de arriba abajo, para que los de delante tapen a los de detrás.
    for (const i of cells) this.objects(ctx, i, ...P(i));
    tex.refresh();
    const img = this.scene.add.image(ox * T, oy * T, key).setOrigin(0).setScale(1 / S).setDepth(0.2).setVisible(this.detailOn);
    this.chunks.set(k, { img, used: this.frame });
  }

  private ground(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const w = this.world;
    const t = w.terrain[i];
    const r = rng(i * 7 + 1);
    if (isWater(t) && t !== Terrain.River) {
      const deep = t === Terrain.Sea;
      ctx.fillStyle = deep ? '#7a9cae' : '#9cbcc4';
      ctx.fillRect(x, y, C, C);
      // Olas en pixel art: pequeñas crestas claras.
      ctx.fillStyle = deep ? 'rgba(220,235,240,0.35)' : 'rgba(240,248,245,0.55)';
      for (let k = 0; k < (deep ? 3 : 5); k++) {
        const wx = Math.floor(r() * (C - 10)), wy = Math.floor(r() * (C - 4));
        ctx.fillRect(x + wx, y + wy, 6, 1);
        ctx.fillRect(x + wx + 2, y + wy - 1, 3, 1);
      }
      // Espuma a lo largo de la costa.
      const cx = i % MAP_W;
      const land = (n: number) => n >= 0 && n < MAP_CELLS && !isWater(w.terrain[n]);
      ctx.fillStyle = 'rgba(250,252,248,0.75)';
      if (cx > 0 && land(i - 1)) for (let s = 2; s < C; s += 5) ctx.fillRect(x + 2 + (s % 3), y + s, 2, 2);
      if (cx < MAP_W - 1 && land(i + 1)) for (let s = 2; s < C; s += 5) ctx.fillRect(x + C - 4 - (s % 3), y + s, 2, 2);
      if (land(i - MAP_W)) for (let s = 2; s < C; s += 5) ctx.fillRect(x + s, y + 2 + (s % 3), 2, 2);
      if (land(i + MAP_W)) for (let s = 2; s < C; s += 5) ctx.fillRect(x + s, y + C - 4 - (s % 3), 2, 2);
      // Calas: si dos lados y la diagonal son tierra, la esquina se rellena en curva.
      const Lw = cx > 0 && land(i - 1), Rw = cx < MAP_W - 1 && land(i + 1), Uw = land(i - MAP_W), Dw = land(i + MAP_W);
      const gnd = (n: number) => shade(GROUND[w.terrain[n]] ?? '#d9cf98', 1);
      if (Lw && Uw && land(i - MAP_W - 1)) this.roundCorner(ctx, x, y, 0, gnd(i - 1));
      if (Rw && Uw && land(i - MAP_W + 1)) this.roundCorner(ctx, x, y, 1, gnd(i + 1));
      if (Lw && Dw && land(i + MAP_W - 1)) this.roundCorner(ctx, x, y, 2, gnd(i - 1));
      if (Rw && Dw && land(i + MAP_W + 1)) this.roundCorner(ctx, x, y, 3, gnd(i + 1));
      return;
    }
    const base = GROUND[t] ?? '#d9cf98';
    ctx.fillStyle = shade(base, 0.97 + hash(i) * 0.06);
    ctx.fillRect(x, y, C, C);
    // Textura del suelo: motas, briznas, ondas de arena…
    const dark = shade(base, 0.86), light = shade(base, 1.08);
    for (let k = 0; k < 14; k++) {
      ctx.fillStyle = k % 2 ? dark : light;
      ctx.fillRect(x + Math.floor(r() * C), y + Math.floor(r() * C), k % 3 ? 1 : 2, 1);
    }
    if (t === Terrain.Plains || t === Terrain.River || t === Terrain.Hill) {
      for (let k = 0; k < 5; k++) {
        const gx = x + 2 + Math.floor(r() * (C - 6)), gy = y + 3 + Math.floor(r() * (C - 6));
        ctx.fillStyle = r() < 0.5 ? '#9fa060' : '#8c9a52';
        ctx.fillRect(gx, gy, 1, 2);
        ctx.fillRect(gx + 2, gy - 1, 1, 3);
        ctx.fillRect(gx + 4, gy, 1, 2);
      }
      if (r() < 0.3) {
        ctx.fillStyle = r() < 0.5 ? '#c8574a' : '#e8d870';
        ctx.fillRect(x + 4 + Math.floor(r() * (C - 8)), y + 4 + Math.floor(r() * (C - 8)), 1, 1);
      }
    } else if (t === Terrain.Desert) {
      ctx.fillStyle = '#cfae6c';
      for (let k = 0; k < 4; k++) {
        const dx = x + Math.floor(r() * (C - 14)), dy = y + 6 + Math.floor(r() * (C - 10));
        ctx.fillRect(dx, dy, 10, 1);
        ctx.fillRect(dx + 3, dy - 1, 5, 1);
      }
    } else if (t === Terrain.Marsh) {
      for (let k = 0; k < 4; k++) {
        const px = x + 3 + Math.floor(r() * (C - 14)), py = y + 6 + Math.floor(r() * (C - 10));
        ctx.fillStyle = '#7fa3ae';
        ctx.fillRect(px, py, 9, 3);
        ctx.fillStyle = '#5d7a3e';
        ctx.fillRect(px - 1, py - 4, 1, 5);
        ctx.fillRect(px + 9, py - 5, 1, 6);
        ctx.fillRect(px + 11, py - 3, 1, 4);
      }
    } else if (t === Terrain.Snow) {
      ctx.fillStyle = '#d5dde2';
      for (let k = 0; k < 4; k++) ctx.fillRect(x + Math.floor(r() * (C - 8)), y + Math.floor(r() * C), 7, 1);
    }
    // Campos de labor y pastos.
    const poi = this.pois.get(i);
    if (poi === 'field' || poi === 'mill') this.fields(ctx, i, x, y);
    // Costa: tinta en los lados que dan al mar.
    const cx = i % MAP_W;
    const sea = (n: number) => n >= 0 && n < MAP_CELLS && isWater(w.terrain[n]) && w.terrain[n] !== Terrain.River;
    ctx.fillStyle = INK;
    if (cx > 0 && sea(i - 1)) ctx.fillRect(x, y, 3, C);
    if (cx < MAP_W - 1 && sea(i + 1)) ctx.fillRect(x + C - 3, y, 3, C);
    if (sea(i - MAP_W)) ctx.fillRect(x, y, C, 3);
    if (sea(i + MAP_W)) ctx.fillRect(x, y + C - 3, C, 3);
    // Esquinas redondeadas: la costa deja de ir en escalones.
    const L = cx > 0 && sea(i - 1), Rr = cx < MAP_W - 1 && sea(i + 1), U = sea(i - MAP_W), D = sea(i + MAP_W);
    if (L && U) this.roundCorner(ctx, x, y, 0, '#9cbcc4');
    if (Rr && U) this.roundCorner(ctx, x, y, 1, '#9cbcc4');
    if (L && D) this.roundCorner(ctx, x, y, 2, '#9cbcc4');
    if (Rr && D) this.roundCorner(ctx, x, y, 3, '#9cbcc4');
  }

  /**
   * Redondea una esquina de la casilla (0 arriba-izq, 1 arriba-der, 2 abajo-izq,
   * 3 abajo-der): fuera del arco pinta `outside` y en el borde, tinta.
   */
  private roundCorner(ctx: CanvasRenderingContext2D, x: number, y: number, corner: number, outside: string) {
    const R = 16;
    const right = corner === 1 || corner === 3, bottom = corner >= 2;
    const ox = right ? x + C - R : x, oy = bottom ? y + C - R : y;
    const ccx = right ? x + C - R : x + R, ccy = bottom ? y + C - R : y + R;
    for (let py = 0; py < R; py++) {
      for (let px = 0; px < R; px++) {
        const gx = ox + px + 0.5, gy = oy + py + 0.5;
        // Solo el cuadrante de la esquina, más allá del centro del arco.
        if ((right ? gx < ccx : gx > ccx) || (bottom ? gy < ccy : gy > ccy)) continue;
        const d = Math.hypot(gx - ccx, gy - ccy);
        if (d > R) ctx.fillStyle = outside;
        else if (d > R - 3) ctx.fillStyle = INK;
        else continue;
        ctx.fillRect(ox + px, oy + py, 1, 1);
      }
    }
  }

  /**
   * Parcelas de cultivo irregulares: trigo, cebada, barbecho, huerta, olivar y
   * viña, cada una con sus surcos en su dirección y algún seto suelto.
   */
  private fields(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const r = rng(i * 13 + 5);
    const crops = ['#e3c766', '#c9b052', '#9fb45a', '#a8834f', '#d6b85c', '#86a04c', '#b7a15a'];
    // Se parte la casilla en parcelas de tamaño desigual.
    const parcels: [number, number, number, number][] = [];
    const split = (px: number, py: number, pw: number, ph: number, depth: number) => {
      if (depth === 0 || pw < 16 || ph < 16 || r() < 0.2) {
        parcels.push([px, py, pw, ph]);
        return;
      }
      if (pw > ph ? r() < 0.75 : r() < 0.25) {
        const cut = Math.floor(pw * (0.35 + r() * 0.3));
        split(px, py, cut, ph, depth - 1);
        split(px + cut, py, pw - cut, ph, depth - 1);
      } else {
        const cut = Math.floor(ph * (0.35 + r() * 0.3));
        split(px, py, pw, cut, depth - 1);
        split(px, py + cut, pw, ph - cut, depth - 1);
      }
    };
    const inset = 2 + Math.floor(r() * 4);
    split(x + inset, y + inset, C - inset * 2, C - inset * 2, 3);
    for (const [px, py, pw, ph] of parcels) {
      if (r() < 0.15) continue; // un trozo sin labrar
      const kind = r();
      const fx = px + 1, fy = py + 1, fw = pw - 2, fh = ph - 2;
      if (kind < 0.12) {
        // Olivar o frutal: hileras de arbolillos.
        ctx.fillStyle = '#c9c08a';
        ctx.fillRect(fx, fy, fw, fh);
        for (let ty = fy + 2; ty < fy + fh - 2; ty += 5) {
          for (let tx = fx + 2; tx < fx + fw - 2; tx += 5) {
            ctx.fillStyle = '#4f6b35';
            ctx.fillRect(tx, ty, 3, 3);
            ctx.fillStyle = '#6f8a4a';
            ctx.fillRect(tx, ty, 2, 1);
          }
        }
        continue;
      }
      if (kind < 0.22) {
        // Viña: puntos en hilera.
        ctx.fillStyle = '#b9a46a';
        ctx.fillRect(fx, fy, fw, fh);
        ctx.fillStyle = '#5d6b2e';
        for (let ty = fy + 1; ty < fy + fh; ty += 3) for (let tx = fx + 1; tx < fx + fw; tx += 2) ctx.fillRect(tx, ty, 1, 1);
        continue;
      }
      const col = crops[Math.floor(r() * crops.length)];
      ctx.fillStyle = col;
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = 'rgba(90,70,40,0.22)';
      if (r() < 0.5) for (let s = fy + 1; s < fy + fh; s += 3) ctx.fillRect(fx, s, fw, 1);
      else for (let s = fx + 1; s < fx + fw; s += 3) ctx.fillRect(s, fy, 1, fh);
      // Seto en alguno de sus lados.
      if (r() < 0.5) {
        ctx.fillStyle = '#6f8a3e';
        if (r() < 0.5) ctx.fillRect(px, py + ph - 1, pw, 2);
        else ctx.fillRect(px + pw - 1, py, 2, ph);
      }
    }
  }

  /** Ríos: cauces con meandros que siguen a los vecinos, y ríos en los bordes. */
  private waterWays(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const w = this.world;
    const t = w.terrain[i];
    const cx = i % MAP_W;
    const nb = [cx > 0 ? i - 1 : -1, cx < MAP_W - 1 ? i + 1 : -1, i >= MAP_W ? i - MAP_W : -1, i + MAP_W < MAP_CELLS ? i + MAP_W : -1];
    const stroke = (draw: () => void) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#3c5f7e';
      ctx.lineWidth = 12;
      ctx.beginPath();
      draw();
      ctx.stroke();
      ctx.strokeStyle = '#4f7fa8';
      ctx.lineWidth = 8;
      ctx.beginPath();
      draw();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(200,225,240,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      draw();
      ctx.stroke();
    };
    if (t === Terrain.River) {
      const mid = C / 2;
      // El centro del cauce se desvía un poco: así serpentea.
      const mx = x + mid + (hash(i, 21) - 0.5) * 14, my = y + mid + (hash(i, 22) - 0.5) * 14;
      const ends: [number, number][] = [];
      const sides: [number, number, number][] = [[nb[0], x, y + mid], [nb[1], x + C, y + mid], [nb[2], x + mid, y], [nb[3], x + mid, y + C]];
      for (const [n, ex, ey] of sides) if (n >= 0 && (w.terrain[n] === Terrain.River || isWater(w.terrain[n]))) ends.push([ex, ey]);
      if (!ends.length) ends.push([x + mid, y + mid]);
      stroke(() => {
        for (const [ex, ey] of ends) {
          ctx.moveTo(mx, my);
          // Curva con el punto de control torcido: meandro.
          const qx = (mx + ex) / 2 + (ey - my) * 0.35, qy = (my + ey) / 2 - (ex - mx) * 0.35;
          ctx.quadraticCurveTo(qx, qy, ex, ey);
        }
      });
      // Juncos en las orillas.
      const r = rng(i * 17);
      ctx.fillStyle = '#5d7a3e';
      for (let k = 0; k < 4; k++) {
        const rx = x + 4 + Math.floor(r() * (C - 8)), ry = y + 4 + Math.floor(r() * (C - 8));
        if (Math.hypot(rx - mx, ry - my) < 9) continue;
        ctx.fillRect(rx, ry, 1, 4);
        ctx.fillRect(rx + 2, ry - 1, 1, 5);
      }
    }
    // Ríos que corren por el borde de la casilla: línea ondulada continua.
    const e = w.edges;
    const wave = (gx: number, gy: number, vertical: boolean) => {
      stroke(() => {
        for (let s = 0; s <= C; s += 4) {
          const o = Math.sin((vertical ? gy * C + s : gx * C + s) / 9) * 3;
          const px = vertical ? x + C + o : x + s, py = vertical ? y + s : y + C + o;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
      });
    };
    const gx = i % MAP_W, gy = Math.floor(i / MAP_W);
    if (hasEdge(e, EDGE_RIVER, edgeId(i, 0))) wave(gx, gy, true);
    if (hasEdge(e, EDGE_RIVER, edgeId(i, 1))) wave(gx, gy, false);
  }

  /**
   * Caminos del trozo: reales anchos y empedrados con bordillo; sendas de
   * tierra con rodadas; puentes donde cruzan un río.
   */
  private roadsChunk(ctx: CanvasRenderingContext2D, cells: number[], ox: number, oy: number) {
    const w = this.world;
    const inSet = new Set(cells);
    const L = (i: number): [number, number] => {
      const [x, y] = this.node(i);
      return [(x - ox * T) * S, (y - oy * T) * S];
    };
    const segs: { a: number; b: number; rank: number }[] = [];
    for (const i of cells) {
      for (const j of roadNeighbors(w.edges, i)) {
        if (j < i && inSet.has(j)) continue;
        segs.push({ a: i, b: j, rank: this.roadRank[edgeOf(i, j)] });
      }
    }
    if (!segs.length) return;
    const pass = (rank: number, width: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const sg of segs) {
        if (sg.rank < rank) continue;
        ctx.moveTo(...L(sg.a));
        ctx.lineTo(...L(sg.b));
      }
      ctx.stroke();
    };
    pass(1, 7, '#6e5032');
    pass(1, 4, '#b08a58');
    // Rodadas de carro en las sendas.
    ctx.fillStyle = 'rgba(110,80,50,0.5)';
    for (const sg of segs) {
      if (sg.rank !== 1) continue;
      const [x1, y1] = L(sg.a), [x2, y2] = L(sg.b);
      const len = Math.hypot(x2 - x1, y2 - y1);
      for (let d = 3; d < len; d += 5) ctx.fillRect(Math.round(x1 + ((x2 - x1) * d) / len), Math.round(y1 + ((y2 - y1) * d) / len), 1, 1);
    }
    if (segs.some((sg) => sg.rank === 2)) {
      pass(2, 15, '#3b2a1a');
      pass(2, 11, '#cbb184');
      // Adoquines a los dos lados del eje.
      for (const sg of segs) {
        if (sg.rank !== 2) continue;
        const [x1, y1] = L(sg.a), [x2, y2] = L(sg.b);
        const len = Math.hypot(x2 - x1, y2 - y1);
        const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
        for (let d = 2, k = 0; d < len; d += 4, k++) {
          const off = k % 2 ? 2.5 : -2.5;
          const px = x1 + ((x2 - x1) * d) / len + nx * off, py = y1 + ((y2 - y1) * d) / len + ny * off;
          ctx.fillStyle = k % 3 ? 'rgba(90,72,48,0.5)' : 'rgba(240,228,200,0.6)';
          ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
        }
      }
    }
    // Puentes.
    for (const sg of segs) {
      const overEdge = hasEdge(w.edges, EDGE_RIVER, edgeOf(sg.a, sg.b));
      const overCell = w.terrain[sg.b] === Terrain.River;
      if (!overEdge && !overCell) continue;
      const [x1, y1] = L(sg.a), [x2, y2] = L(sg.b);
      const [bx, by] = overEdge ? [(x1 + x2) / 2, (y1 + y2) / 2] : [x2, y2];
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.save();
      ctx.translate(Math.round(bx), Math.round(by));
      ctx.rotate(Math.round(ang / (Math.PI / 4)) * (Math.PI / 4));
      ctx.fillStyle = '#3b2a1a';
      ctx.fillRect(-10, -8, 20, 16);
      ctx.fillStyle = sg.rank === 2 ? '#b9ab92' : '#9b7246';
      ctx.fillRect(-9, -6, 18, 12);
      ctx.fillStyle = 'rgba(60,40,20,0.5)';
      for (let d = -8; d < 9; d += 3) ctx.fillRect(d, -6, 1, 12);
      ctx.fillStyle = '#3b2a1a';
      ctx.fillRect(-9, -7, 18, 1);
      ctx.fillRect(-9, 6, 18, 1);
      ctx.restore();
    }
  }

  private objects(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const w = this.world;
    const t = w.terrain[i];
    const r = rng(i * 31 + 9);
    const poi = this.pois.get(i);
    switch (t) {
      case Terrain.Forest: {
        const n = 4 + Math.floor(r() * 3);
        const spots: [number, number][] = [];
        for (let k = 0; k < n; k++) spots.push([4 + Math.floor(r() * (C - 16)), 4 + Math.floor(r() * (C - 16))]);
        spots.sort((a, b) => a[1] - b[1]);
        const conifer = hash(i, 40) < 0.35;
        for (const [tx, ty] of spots) this.tree(ctx, x + tx, y + ty, r(), conifer || r() < 0.15);
        break;
      }
      case Terrain.WoodedHills:
        this.hill(ctx, x, y, r);
        this.tree(ctx, x + 6 + Math.floor(r() * 8), y + 4, r(), r() < 0.4);
        this.tree(ctx, x + 26 + Math.floor(r() * 8), y + 10, r(), r() < 0.4);
        break;
      case Terrain.Hill:
        if (poi !== 'castle' && poi !== 'monastery') this.hill(ctx, x, y, r);
        break;
      case Terrain.Mountain:
        this.mountain(ctx, x, y, r, hash(i, 41) < 0.35);
        break;
      case Terrain.Snow:
        if (hash(i, 42) < 0.4) this.mountain(ctx, x, y, r, true);
        break;
      case Terrain.Desert:
        if (r() < 0.12) this.rocks(ctx, x + 10 + Math.floor(r() * 20), y + 20 + Math.floor(r() * 16));
        break;
    }
    // Campo abierto: árboles sueltos, matorrales, alquerías y prados.
    if ((t === Terrain.Plains || t === Terrain.Hill || t === Terrain.River) && poi === undefined && this.world.areas.get(w.provinceMap[i])?.anchor !== i) {
      if (hash(i, 60) < 0.07 && !roadNeighbors(w.edges, i).length) this.farmstead(ctx, x + 10 + Math.floor(r() * 14), y + 12 + Math.floor(r() * 12), r);
      const n = Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const tx = x + 4 + Math.floor(r() * (C - 16)), ty = y + 4 + Math.floor(r() * (C - 18));
        if (r() < 0.55) this.tree(ctx, tx, ty, r(), false);
        else this.bush(ctx, tx, ty + 6);
      }
    }
    switch (poi) {
      case 'mill': this.mill(ctx, x + 18, y + 8); break;
      case 'castle': this.castle(ctx, x + 6, y + 4, i); break;
      case 'monastery': this.monastery(ctx, x + 6, y + 8); break;
      case 'ruin': this.ruin(ctx, x + 10, y + 14, r); break;
      case 'mine': this.mine(ctx, x + 8, y + 14); break;
      case 'dock': this.dock(ctx, i, x, y); break;
    }
    // El pueblo de la provincia en su casilla principal.
    const pid = w.provinceMap[i];
    if (!pid) return;
    const area = w.areas.get(pid);
    if (area?.anchor === i) this.town(ctx, pid, x, y);
    else if (area && poi === undefined) this.suburb(ctx, i, pid, area.anchor, x, y);
  }

  /** Arrabales: casas a lo largo de los caminos que salen de las villas y ciudades. */
  private suburb(ctx: CanvasRenderingContext2D, i: number, pid: number, anchor: number, x: number, y: number) {
    const p = this.world.provinces.get(pid);
    if (!p) return;
    const tier = settlementTier(p.population);
    if (tier < 2) return;
    const d = Math.abs((i % MAP_W) - (anchor % MAP_W)) + Math.abs(Math.floor(i / MAP_W) - Math.floor(anchor / MAP_W));
    if (d > (tier >= 4 ? 2 : 1)) return;
    const ns = roadNeighbors(this.world.edges, i);
    if (!ns.length) return;
    const r = rng(i * 59 + 3);
    const roofs = ['#a0412d', '#7a3a24', '#8a4a30', '#5e5a66'];
    const n = tier + (d === 1 ? 2 : 0);
    const [nx, ny] = this.node(i);
    const cx = (nx - (i % MAP_W) * T) * S + x, cy = (ny - Math.floor(i / MAP_W) * T) * S + y;
    for (let k = 0; k < n; k++) {
      const ang = r() * Math.PI * 2;
      const dist = 10 + r() * 12;
      this.house(ctx, Math.round(cx + Math.cos(ang) * dist - 5), Math.round(cy + Math.sin(ang) * dist - 4), roofs[Math.floor(r() * roofs.length)]);
    }
  }

  // --- piezas de pixel art (unidades de detalle) ---

  private tree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, conifer: boolean) {
    ctx.fillStyle = 'rgba(60,50,30,0.28)';
    ctx.fillRect(x + 2, y + 13, 10, 3);
    ctx.fillStyle = '#5a3e26';
    ctx.fillRect(x + 6, y + 9, 2, 6);
    if (conifer) {
      const g = r > 0.5 ? '#3f5f36' : '#355431';
      for (let row = 0; row < 12; row++) {
        const half = Math.floor(row / 2) + 1;
        ctx.fillStyle = INK;
        ctx.fillRect(x + 7 - half - 1, y - 2 + row, half * 2 + 2, 1);
        ctx.fillStyle = row % 4 === 3 ? '#2b4428' : g;
        ctx.fillRect(x + 7 - half, y - 2 + row, half * 2, 1);
      }
      ctx.fillStyle = '#6f9a58';
      ctx.fillRect(x + 6, y + 1, 1, 3);
      return;
    }
    const g = r > 0.66 ? '#5d7a3e' : r > 0.33 ? '#4f6b35' : '#6a8a44';
    ctx.fillStyle = INK;
    ctx.fillRect(x + 1, y, 12, 10);
    ctx.fillRect(x + 3, y - 2, 8, 14);
    ctx.fillStyle = g;
    ctx.fillRect(x + 2, y + 1, 10, 8);
    ctx.fillRect(x + 4, y - 1, 6, 12);
    ctx.fillStyle = shade('#86a05a', 0.95 + r * 0.1);
    ctx.fillRect(x + 4, y + 1, 4, 3);
    ctx.fillRect(x + 3, y + 3, 2, 2);
    ctx.fillStyle = 'rgba(30,40,20,0.45)';
    ctx.fillRect(x + 9, y + 3, 3, 6);
    ctx.fillRect(x + 5, y + 8, 6, 2);
  }

  private hill(ctx: CanvasRenderingContext2D, x: number, y: number, r: () => number) {
    const ox = x + 4 + Math.floor(r() * 6), base = y + 38;
    const w = 32, h = 16;
    for (let row = 0; row < h; row++) {
      const half = Math.round(Math.sqrt(1 - Math.pow((h - row) / h, 2)) * (w / 2));
      const cx = ox + w / 2;
      ctx.fillStyle = INK;
      ctx.fillRect(cx - half - 1, base - h + row, half * 2 + 2, 1);
      ctx.fillStyle = '#e3d3a5';
      ctx.fillRect(cx - half, base - h + row, half, 1);
      ctx.fillStyle = '#b8a070';
      ctx.fillRect(cx, base - h + row, half, 1);
    }
    ctx.fillStyle = '#9fa060';
    ctx.fillRect(ox + 8, base - 6, 1, 2);
    ctx.fillRect(ox + 20, base - 9, 1, 2);
  }

  /** Montaña con relieve: cara iluminada, cara en sombra, vetas de roca y nieve. */
  private mountain(ctx: CanvasRenderingContext2D, x: number, y: number, r: () => number, snow: boolean) {
    const peaks = r() < 0.4 ? 2 : 1;
    for (let p = 0; p < peaks; p++) {
      const h = 34 + Math.floor(r() * 14) - p * 10;
      const half = 20 - p * 5;
      const mid = x + 24 + (p ? (r() < 0.5 ? -14 : 14) : Math.floor((r() - 0.5) * 8));
      const base = y + 44 - p * 2;
      const top = base - h;
      for (let row = 0; row < h; row++) {
        const wd = Math.floor((row * half) / h);
        ctx.fillStyle = INK;
        ctx.fillRect(mid - wd - 1, top + row, wd * 2 + 3, 1);
        ctx.fillStyle = '#e9dcc0';
        ctx.fillRect(mid - wd, top + row, wd + 1, 1);
        ctx.fillStyle = '#9c8463';
        ctx.fillRect(mid + 1, top + row, wd, 1);
        // Vetas de roca.
        if (row % 5 === 2 && wd > 3) {
          ctx.fillStyle = 'rgba(80,62,40,0.45)';
          ctx.fillRect(mid - Math.floor(wd / 2), top + row, Math.max(1, Math.floor(wd / 3)), 1);
          ctx.fillRect(mid + 2, top + row + 1, Math.max(1, Math.floor(wd / 2)), 1);
        }
      }
      const capH = snow ? Math.floor(h * 0.45) : Math.floor(h * 0.18);
      for (let row = 0; row < capH; row++) {
        const wd = Math.floor((row * half) / h);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(mid - wd, top + row, wd + 1, 1);
        ctx.fillStyle = '#c9d2d6';
        ctx.fillRect(mid + 1, top + row, wd, 1);
      }
      // Faldas de pedregal.
      ctx.fillStyle = 'rgba(120,100,70,0.5)';
      ctx.fillRect(mid - half + 2, base, half * 2 - 4, 1);
    }
  }

  private bush(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = INK;
    ctx.fillRect(x, y + 1, 7, 4);
    ctx.fillRect(x + 1, y, 5, 6);
    ctx.fillStyle = '#6a8a44';
    ctx.fillRect(x + 1, y + 1, 5, 4);
    ctx.fillStyle = '#86a05a';
    ctx.fillRect(x + 2, y + 1, 2, 1);
  }

  /** Alquería: casa de labor con su huerto y su cerca. */
  private farmstead(ctx: CanvasRenderingContext2D, x: number, y: number, r: () => number) {
    ctx.fillStyle = '#9fb45a';
    ctx.fillRect(x - 6, y + 10, 18, 8);
    ctx.fillStyle = 'rgba(90,70,40,0.3)';
    for (let s = 0; s < 18; s += 3) ctx.fillRect(x - 6 + s, y + 10, 1, 8);
    ctx.fillStyle = '#8a6440';
    for (let s = -8; s < 16; s += 3) ctx.fillRect(x + s, y + 19, 2, 1);
    this.house(ctx, x, y, r() < 0.5 ? '#a0412d' : '#7a3a24');
    if (r() < 0.5) this.house(ctx, x + 12, y + 3, '#8a6440');
  }

  private rocks(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, 8, 5);
    ctx.fillRect(x + 7, y + 2, 5, 3);
    ctx.fillStyle = '#b8a37e';
    ctx.fillRect(x + 1, y + 1, 6, 3);
    ctx.fillStyle = '#d9c9a4';
    ctx.fillRect(x + 1, y + 1, 3, 1);
  }

  private house(ctx: CanvasRenderingContext2D, x: number, y: number, roof: string, big = false) {
    const w = big ? 12 : 9, h = big ? 10 : 8;
    ctx.fillStyle = 'rgba(60,50,30,0.3)';
    ctx.fillRect(x + 2, y + h, w, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#efe4c8';
    ctx.fillRect(x, y + 4, w, h - 4);
    ctx.fillStyle = roof;
    ctx.fillRect(x, y, w, 4);
    ctx.fillStyle = shade(roof.startsWith('#') ? roof : '#a0412d', 0.75);
    ctx.fillRect(x + Math.floor(w / 2), y, Math.ceil(w / 2), 4);
    ctx.fillStyle = INK;
    ctx.fillRect(x + Math.floor(w / 2) - 1, y + h - 3, 2, 3);
    ctx.fillRect(x + 1, y + 5, 2, 2);
    if (big) ctx.fillRect(x + w - 3, y + 5, 2, 2);
    ctx.fillStyle = '#7a6a5a';
    ctx.fillRect(x + w - 3, y - 3, 2, 3);
  }

  private church(ctx: CanvasRenderingContext2D, x: number, y: number, big = false) {
    const w = big ? 18 : 12, h = big ? 12 : 9;
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = '#e6dcc6';
    ctx.fillRect(x, y + 3, w, h - 3);
    ctx.fillStyle = '#6d6a72';
    ctx.fillRect(x, y, w, 3);
    // Campanario con aguja y cruz.
    const tx = x + w - 6;
    ctx.fillStyle = INK;
    ctx.fillRect(tx - 1, y - 12, 7, 13);
    ctx.fillStyle = '#e6dcc6';
    ctx.fillRect(tx, y - 7, 5, 8);
    ctx.fillStyle = '#6d6a72';
    ctx.fillRect(tx + 1, y - 11, 3, 4);
    ctx.fillStyle = INK;
    ctx.fillRect(tx + 2, y - 16, 1, 5);
    ctx.fillRect(tx + 1, y - 15, 3, 1);
    ctx.fillRect(tx + 2, y - 5, 1, 2);
    ctx.fillStyle = '#c9921e';
    ctx.fillRect(x + 3, y + 5, 2, 3);
  }

  private wallRing(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, w + 2, 5);
    ctx.fillRect(x - 1, y + h - 3, w + 2, 5);
    ctx.fillRect(x - 1, y - 1, 5, h + 2);
    ctx.fillRect(x + w - 3, y - 1, 5, h + 2);
    ctx.fillStyle = '#c9bc9c';
    ctx.fillRect(x, y, w, 3);
    ctx.fillRect(x, y + h - 2, w, 3);
    ctx.fillRect(x, y, 3, h);
    ctx.fillRect(x + w - 2, y, 3, h);
    // Almenas.
    ctx.fillStyle = INK;
    for (let s = 2; s < w - 2; s += 4) ctx.fillRect(x + s, y - 2, 2, 1);
    // Torres en las esquinas.
    for (const [tx, ty] of [[x - 3, y - 3], [x + w - 4, y - 3], [x - 3, y + h - 4], [x + w - 4, y + h - 4]]) {
      ctx.fillStyle = INK;
      ctx.fillRect(tx, ty, 8, 8);
      ctx.fillStyle = '#d8ccae';
      ctx.fillRect(tx + 1, ty + 1, 6, 6);
      ctx.fillStyle = '#8f8678';
      ctx.fillRect(tx + 4, ty + 1, 3, 6);
    }
    // Puerta.
    ctx.fillStyle = '#5a3e26';
    ctx.fillRect(x + Math.floor(w / 2) - 3, y + h - 3, 6, 4);
  }

  private keep(ctx: CanvasRenderingContext2D, x: number, y: number, flag: string) {
    ctx.fillStyle = 'rgba(60,50,30,0.3)';
    ctx.fillRect(x + 3, y + 20, 22, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y + 3, 26, 19);
    ctx.fillStyle = '#e4d9bf';
    ctx.fillRect(x, y + 4, 24, 17);
    ctx.fillStyle = '#b3a88f';
    ctx.fillRect(x + 12, y + 4, 12, 17);
    for (const tx of [x - 3, x + 20]) {
      ctx.fillStyle = INK;
      ctx.fillRect(tx, y - 2, 9, 24);
      ctx.fillStyle = '#e4d9bf';
      ctx.fillRect(tx + 1, y - 1, 7, 22);
      ctx.fillStyle = '#7a4a3a';
      ctx.fillRect(tx + 1, y - 4, 7, 3);
    }
    ctx.fillStyle = INK;
    for (let s = 0; s < 24; s += 4) ctx.fillRect(x + s, y + 2, 2, 2);
    ctx.fillRect(x + 10, y + 13, 5, 8);
    ctx.fillRect(x + 4, y + 8, 2, 3);
    ctx.fillRect(x + 17, y + 8, 2, 3);
    // Estandarte del reino.
    ctx.fillRect(x + 12, y - 12, 1, 15);
    ctx.fillStyle = flag;
    ctx.fillRect(x + 13, y - 12, 8, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 13, y - 12, 8, 1);
  }

  /** Pueblo dibujado casa a casa según su tamaño, con iglesia, mercado, murallas y castillo. */
  private town(ctx: CanvasRenderingContext2D, pid: number, x: number, y: number) {
    const w = this.world;
    const p = w.provinces.get(pid);
    if (!p) return;
    const country = w.countryOfProvince(p);
    const capital = country?.capital === pid;
    const tier = settlementTier(p.population);
    const r = rng(pid * 101);
    const cx = x + C / 2, cy = y + C / 2;
    const count = [3, 6, 11, 17, 24][tier];
    const radius = [9, 13, 19, 25, 31][tier];
    const walled = p.buildings.walls >= 1 || tier >= 3 || capital;
    if (walled) {
      const half = radius + 6;
      // Plaza empedrada dentro de las murallas.
      ctx.fillStyle = '#d8c9a0';
      ctx.fillRect(cx - half, cy - half, half * 2, half * 2);
      ctx.fillStyle = 'rgba(120,100,70,0.25)';
      for (let k = 0; k < 40; k++) ctx.fillRect(cx - half + Math.floor(r() * half * 2), cy - half + Math.floor(r() * half * 2), 2, 1);
    }
    const roofs = ['#a0412d', '#7a3a24', '#8a4a30', '#5e5a66', '#b0583a'];
    const spots: [number, number, boolean][] = [];
    for (let k = 0; k < count; k++) {
      const ang = k * 2.4 + r() * 0.6;
      const d = Math.sqrt((k + 0.5) / count) * radius;
      spots.push([Math.round(cx + Math.cos(ang) * d - 5), Math.round(cy + Math.sin(ang) * d - 4), tier >= 2 && r() < 0.3]);
    }
    spots.sort((a, b) => a[1] - b[1]);
    const skipCenter = capital || p.buildings.church || tier >= 2;
    for (const [hx, hy, big] of spots) {
      if (skipCenter && Math.abs(hx + 5 - cx) < 12 && Math.abs(hy + 4 - cy) < 10) continue;
      this.house(ctx, hx, hy, roofs[Math.floor(r() * roofs.length)], big);
    }
    if (p.buildings.market || tier >= 3) {
      // Puestos del mercado con toldos a rayas.
      for (let k = 0; k < 3; k++) {
        const mx = cx - 14 + k * 9, my = cy + 10;
        ctx.fillStyle = INK;
        ctx.fillRect(mx - 1, my - 1, 8, 6);
        ctx.fillStyle = k % 2 ? '#c8574a' : '#3f6fa0';
        ctx.fillRect(mx, my, 6, 2);
        ctx.fillStyle = '#efe4c8';
        ctx.fillRect(mx + 1, my, 1, 2);
        ctx.fillRect(mx + 4, my, 1, 2);
        ctx.fillStyle = '#9b7246';
        ctx.fillRect(mx, my + 2, 6, 2);
      }
    }
    if (p.buildings.barracks) {
      // Tiendas y empalizada del cuartel a un lado.
      const bx = cx + radius + 2, by = cy - 6;
      ctx.fillStyle = '#6e5032';
      for (let s = 0; s < 18; s += 3) ctx.fillRect(bx + s, by + 12, 2, 5);
      for (let k = 0; k < 2; k++) {
        ctx.fillStyle = INK;
        ctx.fillRect(bx + k * 9, by, 8, 9);
        ctx.fillStyle = '#e8dcc0';
        ctx.fillRect(bx + 1 + k * 9, by + 3, 6, 5);
        ctx.fillRect(bx + 3 + k * 9, by + 1, 2, 2);
      }
    }
    if (capital) this.keep(ctx, cx - 12, cy - 12, country?.color ?? '#7a1f2b');
    else if (p.buildings.church || tier >= 2) this.church(ctx, cx - 8, cy - 4, tier >= 3);
    if (walled) {
      const half = radius + 6;
      this.wallRing(ctx, cx - half, cy - half, half * 2, half * 2);
    }
  }

  private mill(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y + 7, 12, 15);
    ctx.fillStyle = '#efe4c8';
    ctx.fillRect(x, y + 8, 10, 13);
    ctx.fillStyle = '#7a3a24';
    ctx.fillRect(x, y + 5, 10, 4);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 4, y + 16, 3, 5);
    // Aspas en cruz.
    ctx.fillStyle = '#5a3e26';
    ctx.fillRect(x + 4, y - 4, 2, 22);
    ctx.fillRect(x - 6, y + 6, 22, 2);
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(x + 6, y - 4, 3, 9);
    ctx.fillRect(x + 1, y + 8, 3, 9);
    ctx.fillRect(x - 6, y + 3, 9, 3);
    ctx.fillRect(x + 7, y + 8, 9, 3);
  }

  private castle(ctx: CanvasRenderingContext2D, x: number, y: number, i: number) {
    // Cerro y castillo encima.
    ctx.fillStyle = '#b8a070';
    ctx.fillRect(x - 2, y + 30, 40, 8);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 3, y + 29, 42, 1);
    this.wallRing(ctx, x + 2, y + 10, 32, 22);
    const owner = this.world.countryOfCell(i);
    this.keep(ctx, x + 8, y + 2, owner?.color ?? '#7a6a5a');
  }

  private monastery(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y + 6, 36, 26);
    ctx.fillStyle = '#e6dcc6';
    ctx.fillRect(x, y + 7, 34, 24);
    // Claustro con jardín.
    ctx.fillStyle = '#86a04c';
    ctx.fillRect(x + 6, y + 13, 12, 12);
    ctx.fillStyle = '#c9bc9c';
    for (let s = 0; s < 12; s += 3) {
      ctx.fillRect(x + 6 + s, y + 13, 1, 1);
      ctx.fillRect(x + 6 + s, y + 24, 1, 1);
    }
    ctx.fillStyle = '#5e5a66';
    ctx.fillRect(x, y + 6, 34, 3);
    this.church(ctx, x + 20, y + 14);
  }

  private ruin(ctx: CanvasRenderingContext2D, x: number, y: number, r: () => number) {
    ctx.fillStyle = 'rgba(80,70,50,0.25)';
    ctx.fillRect(x - 2, y + 14, 30, 3);
    const walls: [number, number, number, number][] = [[0, 4, 4, 12], [0, 12, 26, 4], [22, 2, 4, 14], [10, 8, 4, 8]];
    for (const [wx, wy, ww, wh] of walls) {
      const cut = Math.floor(r() * 4);
      ctx.fillStyle = INK;
      ctx.fillRect(x + wx - 1, y + wy - 1 + cut, ww + 2, wh + 2 - cut);
      ctx.fillStyle = '#b9b2a2';
      ctx.fillRect(x + wx, y + wy + cut, ww, wh - cut);
    }
    ctx.fillStyle = '#8f8678';
    for (let k = 0; k < 6; k++) ctx.fillRect(x + Math.floor(r() * 28), y + 15 + Math.floor(r() * 4), 2, 2);
    ctx.fillStyle = '#5d7a3e';
    ctx.fillRect(x + 3, y + 3, 2, 3);
    ctx.fillRect(x + 23, y + 1, 2, 2);
  }

  private mine(ctx: CanvasRenderingContext2D, x: number, y: number) {
    // Boca de la mina en la roca, vagoneta y escombrera.
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, 18, 16);
    ctx.fillStyle = '#9c8463';
    ctx.fillRect(x + 1, y + 1, 16, 14);
    ctx.fillStyle = '#2a1f16';
    ctx.fillRect(x + 5, y + 5, 8, 10);
    ctx.fillStyle = '#6e5032';
    ctx.fillRect(x + 4, y + 4, 10, 2);
    ctx.fillRect(x + 4, y + 4, 2, 11);
    ctx.fillRect(x + 12, y + 4, 2, 11);
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(x + 18, y + 13, 14, 1);
    ctx.fillRect(x + 18, y + 15, 14, 1);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 22, y + 8, 7, 5);
    ctx.fillStyle = '#7d7468';
    ctx.fillRect(x + 23, y + 7, 5, 2);
    ctx.fillStyle = '#8a7d6a';
    ctx.fillRect(x - 6, y + 12, 6, 4);
    ctx.fillRect(x - 4, y + 10, 3, 2);
  }

  private dock(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const w = this.world;
    // El muelle sale desde el lado de tierra.
    const land = [i - 1, i + 1, i - MAP_W, i + MAP_W].find((n) => n >= 0 && n < MAP_CELLS && !isWater(w.terrain[n]));
    const d = land === undefined ? 0 : land - i;
    ctx.fillStyle = '#5a3e26';
    if (d === -1 || d === 1) {
      const px = d === -1 ? x : x + C - 26;
      ctx.fillRect(px, y + 20, 26, 7);
      ctx.fillStyle = '#9b7246';
      ctx.fillRect(px + 1, y + 21, 24, 5);
      ctx.fillStyle = '#5a3e26';
      for (let s = 2; s < 26; s += 6) ctx.fillRect(px + s, y + 27, 2, 4);
    } else {
      const py = d === -MAP_W ? y : y + C - 26;
      ctx.fillRect(x + 20, py, 7, 26);
      ctx.fillStyle = '#9b7246';
      ctx.fillRect(x + 21, py + 1, 5, 24);
    }
    // Barcos amarrados.
    this.ship(ctx, x + 6, y + 30);
    this.ship(ctx, x + 28, y + 6);
  }

  private ship(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = 'rgba(40,60,80,0.35)';
    ctx.fillRect(x - 1, y + 7, 16, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y + 3, 16, 5);
    ctx.fillStyle = '#7a4a2a';
    ctx.fillRect(x, y + 4, 14, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 6, y - 9, 1, 13);
    ctx.fillStyle = '#efe4c8';
    ctx.fillRect(x + 2, y - 8, 4, 9);
    ctx.fillRect(x + 7, y - 7, 4, 7);
  }

  // --- vida animada ---

  private makeAgentTextures() {
    const tx = this.scene.textures;
    const make = (key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
      if (tx.exists(key)) return;
      const t = tx.createCanvas(key, w, h)!;
      const c = t.getContext();
      draw(c);
      t.refresh();
    };
    const px = (c: CanvasRenderingContext2D, col: string, x: number, y: number, w = 1, h = 1) => {
      c.fillStyle = col;
      c.fillRect(x, y, w, h);
    };
    // Caminante (dos pasos) con ropa de varios colores.
    const clothes = ['#7a3a24', '#3f6fa0', '#5d7a3e', '#8a6440', '#6d4c7a'];
    clothes.forEach((cl, n) => {
      for (const step of [0, 1]) {
        make(`ag-walker-${n}-${step}`, 7, 11, (c) => {
          px(c, INK, 2, 0, 3, 3);
          px(c, '#e8c39e', 3, 1, 1, 1);
          px(c, INK, 1, 3, 5, 5);
          px(c, cl, 2, 3, 3, 4);
          px(c, INK, step ? 1 : 2, 8, 1, 3);
          px(c, INK, step ? 4 : 4, 8, 1, step ? 2 : 3);
          px(c, '#c9921e', 5, 4, 1, 1);
        });
      }
    });
    // Carreta de bueyes.
    for (const step of [0, 1]) {
      make(`ag-cart-${step}`, 24, 12, (c) => {
        px(c, INK, 0, 2, 10, 7);
        px(c, '#8a6440', 1, 3, 8, 4);
        px(c, '#e3c766', 1, 1, 8, 3);
        px(c, INK, 2, 8, 3, 3);
        px(c, INK, 6, 8, 3, 3);
        px(c, '#5a3e26', 10, 5, 4, 1);
        px(c, INK, 13, 2, 9, 6);
        px(c, '#a07a4a', 14, 3, 7, 4);
        px(c, '#efe4c8', 20, 2, 2, 1);
        px(c, INK, step ? 14 : 15, 8, 1, 3);
        px(c, INK, step ? 20 : 19, 8, 1, 3);
      });
    }
    // Carromato de mercader (lona blanca).
    for (const step of [0, 1]) {
      make(`ag-wagon-${step}`, 26, 14, (c) => {
        px(c, INK, 0, 0, 12, 10);
        px(c, '#efe8d6', 1, 1, 10, 6);
        px(c, '#d8cbb0', 1, 5, 10, 2);
        px(c, '#7a4a2a', 1, 7, 10, 2);
        px(c, INK, 1, 9, 3, 3);
        px(c, INK, 8, 9, 3, 3);
        px(c, '#5a3e26', 12, 7, 4, 1);
        px(c, INK, 15, 3, 10, 7);
        px(c, '#6e4a2e', 16, 4, 8, 4);
        px(c, INK, 23, 1, 3, 4);
        px(c, INK, step ? 16 : 17, 10, 1, 4);
        px(c, INK, step ? 23 : 22, 10, 1, 4);
      });
    }
    // Jinete.
    for (const step of [0, 1]) {
      make(`ag-rider-${step}`, 14, 14, (c) => {
        px(c, INK, 5, 0, 3, 3);
        px(c, '#e8c39e', 6, 1, 1, 1);
        px(c, INK, 4, 3, 5, 4);
        px(c, '#8a1f2b', 5, 3, 3, 3);
        px(c, INK, 1, 6, 12, 5);
        px(c, '#6e4a2e', 2, 7, 10, 3);
        px(c, INK, 11, 4, 3, 4);
        px(c, INK, step ? 2 : 3, 11, 1, 3);
        px(c, INK, step ? 11 : 10, 11, 1, 3);
        px(c, INK, 0, 7, 1, 3);
      });
    }
    // Oveja y vaca.
    for (const step of [0, 1]) {
      make(`ag-sheep-${step}`, 8, 6, (c) => {
        px(c, INK, 0, 0, 7, 4);
        px(c, '#f2eee2', 1, 1, 5, 2);
        px(c, INK, 6, 1, 2, 2);
        px(c, INK, step ? 1 : 2, 4, 1, 2);
        px(c, INK, step ? 5 : 4, 4, 1, 2);
      });
      make(`ag-cow-${step}`, 11, 8, (c) => {
        px(c, INK, 0, 1, 9, 5);
        px(c, '#8a5a3a', 1, 2, 7, 3);
        px(c, '#efe4c8', 3, 2, 2, 2);
        px(c, INK, 8, 0, 3, 4);
        px(c, INK, step ? 1 : 2, 6, 1, 2);
        px(c, INK, step ? 7 : 6, 6, 1, 2);
      });
    }
    // Barca de vela.
    for (const step of [0, 1]) {
      make(`ag-boat-${step}`, 16, 16, (c) => {
        px(c, 'rgba(240,248,245,0.7)', 0, 13 + step, 4, 1);
        px(c, INK, 1, 9, 14, 5);
        px(c, '#7a4a2a', 2, 10, 12, 3);
        px(c, INK, 8, 0, 1, 10);
        px(c, '#efe4c8', 3, 1, 5, 8);
        px(c, '#c8574a', 3, 1, 5, 2);
      });
    }
  }

  private spawnAgent(kind: Agent['kind'], home: number, x: number, y: number): Agent {
    const step = 0;
    const key = kind === 'walker' || kind === 'farmer' ? `ag-walker-${Math.floor(Math.random() * 5)}-${step}` : `ag-${kind}-${step}`;
    const sprite = this.scene.add.image(x, y, key).setScale(1 / S).setOrigin(0.5, 1).setDepth(4);
    const speed = { walker: 7, farmer: 3, cart: 5, wagon: 6, rider: 14, sheep: 2, cow: 1.5, boat: 6 }[kind];
    const a: Agent = { kind, sprite, a: home, b: home, prev: -1, t: 1, speed, home, hx: x, hy: y, tx: x, ty: y, phase: Math.random() * 10 };
    this.agents.push(a);
    return a;
  }

  private updateLife(dt: number, zoom: number) {
    const on = zoom >= LIFE_ZOOM;
    if (!on) {
      if (this.agents.length) {
        for (const a of this.agents) a.sprite.destroy();
        this.agents = [];
      }
      return;
    }
    const v = this.scene.cameras.main.worldView;
    const margin = 3 * T;
    this.lifeTimer -= dt;
    if (this.lifeTimer <= 0) {
      this.lifeTimer = 1000;
      // Fuera los que se han salido de la vista.
      this.agents = this.agents.filter((a) => {
        const inside = a.sprite.x > v.x - margin && a.sprite.x < v.x + v.width + margin && a.sprite.y > v.y - margin && a.sprite.y < v.y + v.height + margin;
        if (!inside) a.sprite.destroy();
        return inside;
      });
      this.populate(v);
    }
    const ctr = (i: number): [number, number] => { const [x, y] = this.node(i); return [x, y + 2]; };
    const step = Math.floor(performance.now() / 260) % 2;
    for (const a of this.agents) {
      const sec = dt / 1000;
      let moving = true;
      if (a.kind === 'walker' || a.kind === 'cart' || a.kind === 'rider' || a.kind === 'wagon') {
        const [x1, y1] = ctr(a.a), [x2, y2] = ctr(a.b);
        const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
        a.t += (a.speed * sec) / len;
        if (a.t >= 1) {
          const ns = roadNeighbors(this.world.edges, a.b).filter((n) => n !== a.a);
          // Carretas y carromatos prefieren los caminos reales.
          const pref = a.kind === 'cart' || a.kind === 'wagon' ? ns.filter((n) => this.roadRank[edgeOf(a.b, n)] === 2) : ns;
          const opts = pref.length ? pref : ns.length ? ns : [a.a];
          a.a = a.b;
          a.b = opts[Math.floor(Math.random() * opts.length)];
          a.t = 0;
        }
        const [p1x, p1y] = ctr(a.a), [p2x, p2y] = ctr(a.b);
        a.sprite.setPosition(p1x + (p2x - p1x) * a.t, p1y + (p2y - p1y) * a.t);
        if (p2x !== p1x) a.sprite.setFlipX(p2x < p1x);
      } else {
        // Ganado, labriegos y barcas: pasean hacia un punto y eligen otro.
        const dx = a.tx - a.sprite.x, dy = a.ty - a.sprite.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.5) {
          moving = false;
          a.phase -= sec;
          if (a.phase <= 0) {
            const range = a.kind === 'boat' ? T * 1.4 : a.kind === 'farmer' ? T * 0.35 : T * 0.4;
            const nx = a.hx + (Math.random() - 0.5) * 2 * range, ny = a.hy + (Math.random() - 0.5) * 2 * range;
            const cell = Math.floor(ny / T) * MAP_W + Math.floor(nx / T);
            // Las barcas no salen del agua.
            const ok = nx >= 0 && ny >= 0 && cell >= 0 && cell < MAP_CELLS && (a.kind !== 'boat' || (isWater(this.world.terrain[cell]) && this.world.terrain[cell] !== Terrain.River));
            if (ok) {
              a.tx = nx;
              a.ty = ny;
            }
            a.phase = 1 + Math.random() * 4;
          }
        } else {
          const m = Math.min(d, a.speed * sec);
          a.sprite.setPosition(a.sprite.x + (dx / d) * m, a.sprite.y + (dy / d) * m);
          if (Math.abs(dx) > 0.1) a.sprite.setFlipX(dx < 0);
        }
      }
      const base = a.kind === 'walker' || a.kind === 'farmer' ? a.sprite.texture.key.slice(0, -1) : `ag-${a.kind}-`;
      const want = base + (moving ? step : 0);
      if (a.sprite.texture.key !== want) a.sprite.setTexture(want);
    }
  }

  /** Llena la vista de gente: caminantes y carretas por los caminos, rebaños, labriegos y barcas. */
  private populate(v: Phaser.Geom.Rectangle) {
    const x0 = Math.max(0, Math.floor(v.x / T)), x1 = Math.min(MAP_W - 1, Math.ceil((v.x + v.width) / T));
    const y0 = Math.max(0, Math.floor(v.y / T)), y1 = Math.min(MAP_H - 1, Math.ceil((v.y + v.height) / T));
    const roads: number[] = [];
    const pastures: number[] = [];
    const fields: number[] = [];
    const docks: number[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * MAP_W + x;
        const poi = this.pois.get(i);
        if (poi === 'pasture') pastures.push(i);
        else if (poi === 'field') fields.push(i);
        else if (poi === 'dock') docks.push(i);
        if (roadNeighbors(this.world.edges, i).length) roads.push(i);
      }
    }
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const cap = small ? 0.6 : 1;
    const count = (k: Agent['kind'][]) => this.agents.filter((a) => k.includes(a.kind)).length;
    const pick = <X>(arr: X[]) => arr[Math.floor(Math.random() * arr.length)];
    const ctr = (i: number): [number, number] => { const [x, y] = this.node(i); return [x, y + 2]; };
    // Por los caminos.
    const roadTarget = Math.min(Math.round(45 * cap), Math.ceil(roads.length / 4));
    for (let n = count(['walker', 'cart', 'rider', 'wagon']); n < roadTarget && roads.length; n++) {
      const c = pick(roads);
      const ns = roadNeighbors(this.world.edges, c);
      if (!ns.length) continue;
      const royal = ns.some((x) => this.roadRank[edgeOf(c, x)] === 2);
      const roll = Math.random();
      const kind: Agent['kind'] = royal ? (roll < 0.35 ? 'cart' : roll < 0.55 ? 'wagon' : roll < 0.75 ? 'rider' : 'walker') : roll < 0.7 ? 'walker' : roll < 0.85 ? 'cart' : 'rider';
      const a = this.spawnAgent(kind, c, ...ctr(c));
      a.a = c;
      a.b = pick(ns);
      a.t = Math.random();
    }
    // Rebaños con su pastor.
    const herdTarget = Math.min(Math.round(10 * cap), pastures.length);
    const herds = new Set(this.agents.filter((a) => a.kind === 'sheep' || a.kind === 'cow').map((a) => a.home));
    for (let n = herds.size; n < herdTarget; n++) {
      const c = pick(pastures.filter((p) => !herds.has(p)));
      if (c === undefined) break;
      herds.add(c);
      const [hx, hy] = ctr(c);
      const kind = hash(c, 50) < 0.6 ? 'sheep' : 'cow';
      const k = kind === 'sheep' ? 4 + Math.floor(Math.random() * 3) : 2 + Math.floor(Math.random() * 2);
      for (let s = 0; s < k; s++) {
        const a = this.spawnAgent(kind, c, hx + (Math.random() - 0.5) * 10, hy + (Math.random() - 0.5) * 8);
        a.hx = hx;
        a.hy = hy;
        a.tx = a.sprite.x;
        a.ty = a.sprite.y;
      }
      const shepherd = this.spawnAgent('farmer', c, hx + 6, hy + 4);
      shepherd.hx = hx;
      shepherd.hy = hy;
      shepherd.tx = shepherd.sprite.x;
      shepherd.ty = shepherd.sprite.y;
    }
    // Labriegos en los campos.
    const farmTarget = Math.min(Math.round(12 * cap), fields.length);
    const farmed = new Set(this.agents.filter((a) => a.kind === 'farmer').map((a) => a.home));
    for (let n = count(['farmer']) - herds.size; n < farmTarget; n++) {
      const c = pick(fields.filter((f) => !farmed.has(f)));
      if (c === undefined) break;
      farmed.add(c);
      const [hx, hy] = ctr(c);
      const a = this.spawnAgent('farmer', c, hx, hy);
      a.hx = hx;
      a.hy = hy;
      a.tx = hx;
      a.ty = hy;
    }
    // Barcas junto a los muelles.
    const boats = new Set(this.agents.filter((a) => a.kind === 'boat').map((a) => a.home));
    for (const d of docks) {
      if (boats.has(d) || boats.size >= Math.round(6 * cap)) continue;
      boats.add(d);
      const [hx, hy] = ctr(d);
      const a = this.spawnAgent('boat', d, hx, hy);
      a.hx = hx;
      a.hy = hy;
      a.tx = hx;
      a.ty = hy;
    }
  }
}
