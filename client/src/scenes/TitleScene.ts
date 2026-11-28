import Phaser from 'phaser';

const TILE = 16;
// Ancho del mapa en casillas antes de repetirse. Múltiplo de 9 para que el
// patrón de detalles también encaje al dar la vuelta.
const PERIOD = 144;
const K = (Math.PI * 2) / PERIOD;
// Velocidad de desplazamiento en casillas por milisegundo.
const SPEED = 0.004;
const TEX_KEY = 'title-map';
// Paleta barroca: mar, costa, prados, bosque, montaña.
const COLORS = ['#1d3557', '#264a73', '#c9b27c', '#6a8f3a', '#4d6b2b', '#2f4a22', '#7d6b5a', '#b9aea0'];

/**
 * Escena de fondo: un mapa de casillas procedural que se desplaza en bucle.
 * El mapa se pinta UNA vez en una textura que se repite horizontalmente y
 * cada frame solo se mueve su posición, así va fluido a 60 fps.
 * En fases siguientes aquí vivirá el mapa real de provincias.
 */
export class TitleScene extends Phaser.Scene {
  private offset = 0;
  private bg?: Phaser.GameObjects.TileSprite;
  private seed = Math.random() * 1000;

  constructor() {
    super('title');
  }

  create() {
    this.build();
    this.scale.on('resize', () => this.build());
  }

  update(_t: number, dt: number) {
    if (!this.bg) return;
    this.offset = (this.offset + dt * SPEED) % PERIOD;
    this.bg.tilePositionX = Math.round(this.offset * TILE);
  }

  /** Altura del terreno; periódica en x (periodo PERIOD) para que el bucle no tenga costura. */
  private height(x: number, y: number): number {
    const s = this.seed;
    return (
      Math.sin(x * 4 * K + s) * Math.cos(y * 0.21 - s) +
      0.5 * Math.sin(x * 2 * K + y * 0.09 + s * 2) +
      0.25 * Math.cos(x * 10 * K - y * 0.37)
    );
  }

  private build() {
    const { width, height } = this.scale;
    const rows = Math.ceil(height / TILE) + 1;
    const texW = PERIOD * TILE;
    const texH = rows * TILE;

    if (this.textures.exists(TEX_KEY)) this.textures.remove(TEX_KEY);
    const tex = this.textures.createCanvas(TEX_KEY, texW, texH)!;
    const ctx = tex.getContext();

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < PERIOD; x++) {
        const h = this.height(x, y);
        const idx = Math.max(0, Math.min(COLORS.length - 1, Math.floor((h + 1.2) * 3)));
        ctx.fillStyle = COLORS[idx];
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        // pequeño detalle de pixel art
        if (idx >= 3 && idx <= 5 && (x * 7 + y * 13) % 9 === 0) {
          ctx.fillStyle = '#1f2f16';
          ctx.fillRect(x * TILE + 6, y * TILE + 4, 4, 8);
        }
      }
    }
    // Velo oscuro para que el panel resalte.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, texW, texH);
    tex.refresh();

    if (this.bg) this.bg.destroy();
    this.bg = this.add.tileSprite(0, 0, width, height, TEX_KEY).setOrigin(0, 0);
    this.bg.tilePositionX = Math.round(this.offset * TILE);
  }
}
