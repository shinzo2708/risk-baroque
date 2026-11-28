import Phaser from 'phaser';

const TILE = 16;
// Paleta barroca: mar, costa, prados, bosque, montaña.
const COLORS = [0x1d3557, 0x264a73, 0xc9b27c, 0x6a8f3a, 0x4d6b2b, 0x2f4a22, 0x7d6b5a, 0xb9aea0];

/**
 * Escena de fondo: un mapa de casillas procedural animado.
 * En fases siguientes aquí vivirá el mapa real de provincias.
 */
export class TitleScene extends Phaser.Scene {
  private offset = 0;
  private gfx!: Phaser.GameObjects.Graphics;
  private seed = Math.random() * 1000;

  constructor() {
    super('title');
  }

  create() {
    this.gfx = this.add.graphics();
    this.scale.on('resize', () => this.draw());
    this.draw();
  }

  update(_t: number, dt: number) {
    this.offset += dt * 0.004;
    if (Math.floor(this.offset) !== Math.floor(this.offset - dt * 0.004)) this.draw();
  }

  private height(x: number, y: number): number {
    const s = this.seed;
    return (
      Math.sin(x * 0.18 + s) * Math.cos(y * 0.21 - s) +
      0.5 * Math.sin((x + y) * 0.09 + s * 2) +
      0.25 * Math.cos(x * 0.43 - y * 0.37)
    );
  }

  private draw() {
    const { width, height } = this.scale;
    const cols = Math.ceil(width / TILE) + 1;
    const rows = Math.ceil(height / TILE) + 1;
    const shift = Math.floor(this.offset);
    this.gfx.clear();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const h = this.height(x + shift, y);
        const idx = Math.max(0, Math.min(COLORS.length - 1, Math.floor((h + 1.2) * 3)));
        this.gfx.fillStyle(COLORS[idx], 1);
        this.gfx.fillRect(x * TILE, y * TILE, TILE, TILE);
        // pequeño detalle de pixel art
        if (idx >= 3 && idx <= 5 && (x * 7 + y * 13 + shift) % 9 === 0) {
          this.gfx.fillStyle(0x1f2f16, 1);
          this.gfx.fillRect(x * TILE + 6, y * TILE + 4, 4, 8);
        }
      }
    }
    this.gfx.fillStyle(0x000000, 0.35);
    this.gfx.fillRect(0, 0, width, height);
  }
}
