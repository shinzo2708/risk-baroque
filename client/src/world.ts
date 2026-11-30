import {
  base64ToBytes,
  decodeU16,
  EDGE_RIVER,
  EDGE_ROAD,
  MAP_CELLS,
  MAP_W,
  provinceAreas,
  provinceGraph,
  provinceGoods,
  type GoodId,
  type HistoryFrame,
  type WeatherId,
  type WeatherState,
  type ProvinceGraph,
  setEdge,
  type Country,
  type PaintOp,
  type Province,
  type ProvinceArea,
  type WorldMeta,
  type WorldSnapshot,
  type Army,
  type MapMark,
  type TurnState,
  type TurnSummary,
  type GameEvent,
  type DiplomacyState,
  type NavalState,
  type SeaZone,
  type Fleet,
  START_YEAR,
} from '@risk/shared';

export type WorldEvent =
  | { type: 'snapshot' }
  | { type: 'cells'; cells: number[] }
  | { type: 'provinces' }
  | { type: 'countries' }
  | { type: 'meta' }
  | { type: 'armies' }
  | { type: 'turn' }
  | { type: 'resolved'; summary: TurnSummary }
  | { type: 'events' }
  | { type: 'diplomacy' }
  | { type: 'naval' }
  | { type: 'visible' }
  | { type: 'history' }
  | { type: 'marks' };

/** Copia local del mundo. El servidor manda; aquí solo se refleja y se pinta. */
export class WorldModel {
  terrain = new Uint8Array(MAP_CELLS);
  provinceMap = new Uint16Array(MAP_CELLS);
  edges = new Uint8Array(MAP_CELLS);
  provinces = new Map<number, Province>();
  countries = new Map<number, Country>();
  meta: WorldMeta = { started: false, turn: 0, raffle: [] };
  armies: Army[] = [];
  /** Caminos de las rutas comerciales por tierra (para las caravanas). */
  tradeRoutes: number[][] = [];
  /** Escenas del mapa (banquetes, obras, migraciones…). */
  marks: MapMark[] = [];
  /** Clima del año en cada reino. */
  weather: WeatherState | null = null;
  /** Niebla de guerra: provincias que ve este rey (null = todo). */
  visible: Set<number> | null = null;
  /** Historia: dueños de las provincias en un año pasado (null = el presente). */
  history: HistoryFrame | null = null;
  private goodsCache: Map<number, GoodId> | null = null;
  private graphCache: ProvinceGraph | null = null;
  events: GameEvent[] = [];
  diplomacy: DiplomacyState = { treaties: [], proposals: [], relations: {} };
  /** Zona marítima de cada casilla (0 = tierra). */
  zoneMap = new Uint16Array(MAP_CELLS);
  zones = new Map<number, SeaZone>();
  fleets: Fleet[] = [];
  explored: Record<string, number[]> = {};
  turn: TurnState = { year: START_YEAR, ready: [], deadline: null, deadlineMinutes: 0 };
  private areaCache: Map<number, ProvinceArea> | null = null;
  private listeners = new Set<(e: WorldEvent) => void>();

  on(fn: (e: WorldEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: WorldEvent) {
    for (const fn of this.listeners) fn(e);
  }

  /** Tamaño, capacidad, oro del terreno y casilla del icono de cada provincia (se recalcula al cambiar casillas). */
  /** Vecindad entre provincias con ríos y caminos (para trazar marchas). */
  get graph(): ProvinceGraph {
    if (!this.graphCache) this.graphCache = provinceGraph(this.terrain, this.provinceMap, this.edges);
    return this.graphCache;
  }

  get areas(): Map<number, ProvinceArea> {
    if (!this.areaCache) this.areaCache = provinceAreas(this.terrain, this.provinceMap);
    return this.areaCache;
  }

  loadSnapshot(s: WorldSnapshot) {
    this.terrain.set(base64ToBytes(s.terrain));
    this.provinceMap.set(decodeU16(s.provinceMap));
    this.edges.set(base64ToBytes(s.edges));
    this.meta = s.meta;
    this.armies = s.armies ?? [];
    this.tradeRoutes = s.tradeRoutes ?? [];
    this.marks = s.marks ?? [];
    this.weather = s.weather ?? null;
    this.visible = s.visible ? new Set(s.visible) : null;
    this.graphCache = null;
    this.goodsCache = null;
    this.events = s.events ?? [];
    this.diplomacy = s.diplomacy ?? this.diplomacy;
    if (s.naval) this.applyNaval(s.naval);
    this.turn = s.turn ?? this.turn;
    this.areaCache = null;
    this.setProvinces(s.provinces, false);
    this.setCountries(s.countries, false);
    this.emit({ type: 'snapshot' });
  }

  applyPaint(op: PaintOp) {
    this.graphCache = null;
    this.goodsCache = null;
    let cells = op.cells;
    if (op.layer === 'terrain' || op.layer === 'province') {
      const arr = op.layer === 'terrain' ? this.terrain : this.provinceMap;
      for (const c of op.cells) arr[c] = op.value;
      this.areaCache = null;
    } else {
      // Bordes: se repintan las dos casillas de cada borde.
      const kind = op.layer === 'river' ? EDGE_RIVER : EDGE_ROAD;
      cells = [];
      for (const e of op.cells) {
        setEdge(this.edges, kind, e, op.value === 1);
        const c = e >> 1;
        cells.push(c, e & 1 ? c + MAP_W : c + 1);
      }
    }
    this.emit({ type: 'cells', cells });
  }

  setProvinces(list: Province[], notify = true) {
    this.provinces = new Map(list.map((p) => [p.id, p]));
    if (notify) this.emit({ type: 'provinces' });
  }

  setCountries(list: Country[], notify = true) {
    this.countries = new Map(list.map((c) => [c.id, c]));
    if (notify) this.emit({ type: 'countries' });
  }

  setArmies(a: Army[]) {
    this.armies = a;
    this.emit({ type: 'armies' });
  }

  private applyNaval(n: NavalState) {
    if (n.zoneMap) this.zoneMap.set(decodeU16(n.zoneMap));
    this.zones = new Map(n.zones.map((z) => [z.id, z]));
    this.fleets = n.fleets;
    this.explored = n.explored;
  }

  setVisible(v: { visible: number[] | null; weather: WeatherState | null }) {
    this.visible = v.visible ? new Set(v.visible) : null;
    this.weather = v.weather;
    this.emit({ type: 'visible' });
  }

  setHistory(h: HistoryFrame | null) {
    this.history = h;
    this.emit({ type: 'history' });
  }

  /** Bien que produce cada provincia. */
  get goods(): Map<number, GoodId> {
    if (!this.goodsCache) this.goodsCache = provinceGoods(this.terrain, this.provinceMap);
    return this.goodsCache;
  }

  /** Clima de un reino este año. */
  weatherOf(countryId: number | null | undefined): WeatherId {
    if (countryId === null || countryId === undefined || !this.weather || this.weather.year !== this.turn.year) return 'normal';
    return this.weather.byCountry[countryId] ?? 'normal';
  }

  setMarks(m: MapMark[]) {
    this.marks = m;
    this.emit({ type: 'marks' });
  }

  setNaval(n: NavalState) {
    this.applyNaval(n);
    this.emit({ type: 'naval' });
  }

  setDiplomacy(d: DiplomacyState) {
    this.diplomacy = d;
    this.emit({ type: 'diplomacy' });
  }

  setEvents(e: GameEvent[]) {
    this.events = e;
    this.emit({ type: 'events' });
  }

  setTurn(t: TurnState) {
    this.turn = t;
    this.emit({ type: 'turn' });
  }

  /** Se ha resuelto un año: el mapa anima conquistas y batallas. */
  resolved(summary: TurnSummary) {
    this.emit({ type: 'resolved', summary });
  }

  setMeta(m: WorldMeta) {
    this.meta = m;
    this.emit({ type: 'meta' });
  }

  countryOfCell(i: number): Country | undefined {
    const p = this.provinces.get(this.provinceMap[i]);
    return p?.countryId != null ? this.countries.get(p.countryId) : undefined;
  }

  countryOfProvince(p: Province | undefined): Country | undefined {
    return p?.countryId != null ? this.countries.get(p.countryId) : undefined;
  }

  cellsOfProvince(id: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < MAP_CELLS; i++) if (this.provinceMap[i] === id) out.push(i);
    return out;
  }
}
