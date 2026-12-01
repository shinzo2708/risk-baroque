// Pixel art de las escenas del mapa, con el mismo estilo que el resto del mapa:
// contorno de tinta (#4a3a2a), la paleta de pergamino, tejados y madera de los
// pueblos, sombra suave y píxeles enteros.
// - Iconos de lejos: 16×16, como los pueblos (se pintan a la escala del mapa).
// - Escenas de cerca: a la resolución de la capa de detalle (3 px por píxel
//   del mapa), como las casas, los caminantes y las carretas.
import type Phaser from 'phaser';
import type { SceneId } from '@risk/shared';

export const INK = '#4a3a2a';
const PAPER = '#efe4c8';
const CANVAS_C = '#e8dcc0';
const WOOD = '#8a6440';
const WOOD_D = '#5a3e26';
const ROOF = '#a0412d';
const ROOF_D = '#7a3a24';
const STONE = '#d8c9a0';
const STONE_D = '#b8a888';
const GOLD = '#c9921e';
const GOLD_L = '#e3c766';
const RED = '#c8574a';
const BLUE = '#3f6fa0';
const GREEN = '#5d7a3e';
const SKIN = '#e8c39e';
const SHADOW = 'rgba(60,50,30,0.3)';

type Ctx = CanvasRenderingContext2D;
const px = (c: Ctx, col: string, x: number, y: number, w = 1, h = 1) => {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
};
/** Caja con contorno de tinta (como las casas del mapa). */
const box = (c: Ctx, col: string, x: number, y: number, w: number, h: number) => {
  px(c, INK, x - 1, y - 1, w + 2, h + 2);
  px(c, col, x, y, w, h);
};

function make(tx: Phaser.Textures.TextureManager, key: string, w: number, h: number, draw: (c: Ctx) => void): string {
  if (tx.exists(key)) return key;
  const t = tx.createCanvas(key, w, h)!;
  const c = t.getContext();
  c.imageSmoothingEnabled = false;
  draw(c);
  t.refresh();
  return key;
}

// --- Iconos de lejos (16×16) ---

/** Motivo de cada escena en un hueco de 14×11 (x 1..14, y 4..14), con el banderín del reino arriba. */
const ICON: Record<SceneId, (c: Ctx, flag: string) => void> = {
  banquete: (c) => {
    box(c, WOOD, 2, 10, 12, 2);
    px(c, WOOD_D, 3, 13, 1, 2); px(c, WOOD_D, 12, 13, 1, 2);
    px(c, PAPER, 3, 8, 3, 1); px(c, PAPER, 10, 8, 3, 1);
    px(c, GOLD_L, 7, 6, 2, 3); px(c, INK, 7, 9, 2, 1);
    px(c, ROOF, 4, 7, 1, 1); px(c, GREEN, 11, 7, 1, 1);
  },
  fiesta: (c, flag) => {
    for (let k = 0; k < 7; k++) px(c, [flag, PAPER, RED, GOLD_L][k % 4], 1 + k * 2, 5 + (k % 2), 2, 2);
    px(c, INK, 1, 4, 14, 1);
    box(c, PAPER, 4, 10, 8, 4);
    px(c, flag, 4, 10, 8, 1);
    px(c, INK, 7, 12, 2, 2);
  },
  feria: (c, flag) => {
    box(c, PAPER, 2, 6, 12, 3);
    for (let k = 0; k < 6; k++) px(c, k % 2 ? flag : RED, 2 + k * 2, 6, 1, 3);
    px(c, INK, 2, 9, 1, 5); px(c, INK, 13, 9, 1, 5);
    box(c, WOOD, 4, 11, 8, 2);
    px(c, GOLD_L, 5, 10, 2, 1); px(c, GREEN, 9, 10, 2, 1);
  },
  torneo: (c, flag) => {
    px(c, WOOD_D, 1, 13, 14, 1);
    px(c, INK, 2, 6, 10, 1); px(c, PAPER, 12, 5, 2, 3);
    box(c, flag, 4, 8, 5, 5);
    px(c, GOLD_L, 6, 10, 1, 1);
    px(c, INK, 10, 9, 3, 4); px(c, '#9b9b9b', 11, 10, 1, 2);
  },
  procesion: (c, flag) => {
    px(c, INK, 7, 3, 1, 11);
    box(c, GOLD_L, 5, 3, 5, 4);
    px(c, GOLD, 7, 4, 1, 2);
    for (let k = 0; k < 3; k++) {
      px(c, INK, 2 + k * 4, 10, 3, 5);
      px(c, k === 1 ? flag : '#6d6255', 3 + k * 4, 11, 1, 3);
    }
  },
  propaganda: (c, flag) => {
    box(c, PAPER, 2, 5, 7, 9);
    px(c, flag, 3, 6, 5, 2);
    px(c, INK, 3, 9, 5, 1); px(c, INK, 3, 11, 4, 1);
    px(c, GOLD, 10, 7, 4, 2); px(c, INK, 10, 9, 1, 4); px(c, GOLD_L, 13, 6, 2, 4);
  },
  desfile: (c, flag) => {
    px(c, INK, 2, 3, 1, 11);
    box(c, flag, 3, 3, 6, 4);
    for (let k = 0; k < 3; k++) {
      px(c, INK, 5 + k * 3, 10, 2, 5);
      px(c, '#9b9b9b', 5 + k * 3, 9, 2, 1);
      px(c, INK, 6 + k * 3, 6, 1, 3);
    }
  },
  leva: (c, flag) => {
    px(c, INK, 3, 7, 7, 1); px(c, INK, 2, 8, 9, 1); px(c, INK, 1, 9, 11, 5);
    px(c, CANVAS_C, 3, 8, 7, 1); px(c, CANVAS_C, 2, 9, 9, 4);
    px(c, INK, 6, 11, 1, 2);
    px(c, INK, 13, 3, 1, 11); box(c, flag, 14, 3, 1, 3);
  },
  saqueo: (c) => {
    box(c, ROOF_D, 3, 9, 9, 5);
    px(c, '#3a3a3a', 3, 9, 4, 2);
    px(c, '#c8502e', 5, 5, 3, 4); px(c, GOLD_L, 6, 6, 1, 3);
    px(c, '#c8502e', 9, 6, 2, 3); px(c, GOLD_L, 9, 7, 1, 2);
    px(c, '#6d6d6d', 4, 2, 2, 2); px(c, '#8a8a8a', 7, 1, 3, 2); px(c, '#6d6d6d', 10, 3, 2, 2);
  },
  obras: (c) => {
    box(c, STONE, 2, 9, 8, 5);
    px(c, STONE_D, 2, 11, 8, 1);
    px(c, WOOD, 3, 5, 1, 4); px(c, WOOD, 8, 5, 1, 4); px(c, WOOD, 3, 6, 6, 1);
    px(c, INK, 12, 2, 1, 12); px(c, INK, 7, 2, 6, 1); px(c, INK, 7, 3, 1, 3);
    px(c, GOLD_L, 6, 6, 2, 1);
  },
  monumento: (c, flag) => {
    px(c, INK, 2, 6, 12, 1); px(c, INK, 4, 4, 8, 2); px(c, INK, 6, 3, 4, 1);
    px(c, PAPER, 5, 4, 6, 1);
    box(c, PAPER, 3, 7, 10, 6);
    for (let k = 0; k < 4; k++) px(c, STONE_D, 4 + k * 3, 8, 1, 5);
    px(c, INK, 1, 14, 14, 1);
    px(c, flag, 7, 2, 2, 1);
  },
  inmigracion: (c) => {
    box(c, PAPER, 8, 9, 6, 4);
    px(c, ROOF, 8, 8, 6, 2); px(c, INK, 10, 11, 2, 2);
    px(c, INK, 2, 8, 3, 7); px(c, SKIN, 3, 9, 1, 1); px(c, BLUE, 3, 11, 1, 2);
    px(c, WOOD, 5, 10, 2, 2);
    px(c, GOLD_L, 3, 4, 4, 1); px(c, GOLD_L, 6, 3, 1, 3);
  },
  emigracion: (c) => {
    px(c, INK, 4, 8, 3, 7); px(c, SKIN, 5, 9, 1, 1); px(c, '#6d6255', 5, 11, 1, 2);
    px(c, INK, 9, 9, 3, 6); px(c, SKIN, 10, 10, 1, 1); px(c, WOOD, 10, 12, 1, 2);
    px(c, WOOD, 1, 10, 3, 3);
    px(c, '#9b9b9b', 10, 4, 4, 1); px(c, '#9b9b9b', 13, 3, 1, 3);
  },
  refugiados: (c) => {
    px(c, INK, 2, 8, 6, 1); px(c, INK, 1, 9, 8, 5); px(c, '#9b8b70', 2, 9, 6, 4);
    px(c, '#7a6a58', 4, 10, 2, 1);
    px(c, INK, 9, 10, 5, 4); px(c, '#9b8b70', 10, 11, 3, 2);
    px(c, '#8a8a8a', 11, 5, 2, 2); px(c, '#6d6d6d', 12, 3, 2, 2);
  },
  peste: (c) => {
    box(c, WOOD_D, 3, 10, 10, 3);
    px(c, WOOD, 4, 11, 8, 1);
    px(c, '#7c9a4a', 3, 4, 3, 2); px(c, '#5d7a3a', 6, 3, 4, 3); px(c, '#7c9a4a', 10, 5, 3, 2);
    px(c, INK, 7, 7, 1, 3);
  },
  hambruna: (c) => {
    for (let k = 0; k < 5; k++) {
      px(c, INK, 2 + k * 3, 6 + (k % 2), 1, 8 - (k % 2));
      px(c, '#9c7e48', 1 + k * 3, 6 + (k % 2), 1, 2);
    }
    box(c, WOOD, 4, 12, 7, 2);
    px(c, WOOD_D, 5, 12, 5, 1);
  },
  mercado: (c, flag) => {
    px(c, INK, 1, 6, 9, 6); px(c, CANVAS_C, 2, 7, 7, 3); px(c, WOOD, 2, 10, 7, 1);
    px(c, INK, 2, 12, 2, 2); px(c, INK, 7, 12, 2, 2);
    px(c, WOOD_D, 10, 10, 2, 1);
    px(c, INK, 11, 7, 4, 5); px(c, '#a07a4a', 12, 8, 2, 3);
    px(c, flag, 4, 4, 3, 2);
  },
  expedicion: (c, flag) => {
    px(c, '#9fc4d8', 1, 13, 14, 1);
    px(c, INK, 2, 10, 12, 3); px(c, '#7a4a2a', 3, 11, 10, 1);
    px(c, INK, 8, 2, 1, 8);
    box(c, PAPER, 4, 3, 3, 6); box(c, PAPER, 9, 4, 3, 5);
    px(c, flag, 8, 1, 3, 1);
  },
  espionaje: (c) => {
    px(c, INK, 4, 3, 7, 11);
    px(c, '#2b2b3b', 5, 4, 5, 9);
    px(c, '#1e1a26', 6, 5, 3, 3);
    px(c, GOLD_L, 6, 6, 1, 1); px(c, GOLD_L, 8, 6, 1, 1);
    px(c, '#9fb3c8', 11, 9, 2, 1);
  },
  conspiracion: (c) => {
    px(c, INK, 3, 4, 6, 10); px(c, '#2b2b3b', 4, 5, 4, 8);
    px(c, '#d8dee2', 11, 2, 1, 8); px(c, INK, 10, 10, 3, 1); px(c, WOOD_D, 11, 11, 1, 3);
    px(c, '#8a1f2b', 11, 6, 1, 2);
  },
};

/** Icono de lejos de una escena (16×16), con el banderín del reino. */
export function iconTexture(scene: Phaser.Scene, id: SceneId, flag: string, secret: boolean): string {
  return make(scene.textures, `mk-ico-${id}-${flag}-${secret ? 1 : 0}`, 16, 16, (c) => {
    // Sombra y base de pergamino recortada, como una cartela del mapa.
    px(c, SHADOW, 2, 15, 13, 1);
    px(c, INK, 0, 1, 16, 14);
    px(c, secret ? '#cfd6dc' : PAPER, 1, 2, 14, 12);
    // Banderín del reino en la esquina.
    px(c, flag, 1, 2, 3, 2);
    ICON[id]?.(c, flag);
  });
}

// --- Escenas de cerca (a la resolución de la capa de detalle) ---

/** Tamaño del lienzo de cada escena, en píxeles de detalle (3 por píxel del mapa). */
export const SCENE_W = 54;
export const SCENE_H = 36;

const tent = (c: Ctx, x: number, y: number, col: string, stripe?: string) => {
  // Tienda de lona con contorno, como las del cuartel del mapa.
  px(c, SHADOW, x + 1, y + 9, 11, 2);
  px(c, INK, x + 4, y - 1, 3, 1);
  px(c, INK, x + 2, y, 7, 2);
  px(c, INK, x, y + 2, 11, 8);
  px(c, col, x + 3, y + 1, 5, 1);
  px(c, col, x + 1, y + 3, 9, 6);
  if (stripe) for (let k = 0; k < 9; k += 3) px(c, stripe, x + 1 + k, y + 3, 1, 6);
  px(c, INK, x + 5, y + 6, 1, 3);
};
const stall = (c: Ctx, x: number, y: number, awning: string) => {
  px(c, SHADOW, x + 1, y + 8, 10, 2);
  px(c, INK, x - 1, y - 1, 12, 5);
  for (let k = 0; k < 10; k++) px(c, k % 2 ? awning : PAPER, x + k, y, 1, 3);
  px(c, INK, x, y + 3, 1, 5);
  px(c, INK, x + 9, y + 3, 1, 5);
  box(c, WOOD, x + 1, y + 5, 8, 2);
  px(c, GOLD_L, x + 2, y + 4, 2, 1);
  px(c, GREEN, x + 5, y + 4, 2, 1);
  px(c, RED, x + 7, y + 4, 1, 1);
};
const house = (c: Ctx, x: number, y: number, roof = ROOF) => {
  px(c, SHADOW, x + 2, y + 8, 9, 2);
  box(c, PAPER, x, y + 4, 9, 4);
  px(c, roof, x, y, 9, 4);
  px(c, ROOF_D, x + 5, y, 4, 4);
  px(c, INK, x - 1, y - 1, 11, 1);
  px(c, INK, x + 4, y + 5, 2, 3);
};
const pole = (c: Ctx, x: number, y: number, h: number, flag: string) => {
  px(c, INK, x, y, 1, h);
  box(c, flag, x + 1, y, 6, 3);
  px(c, 'rgba(255,255,255,0.3)', x + 1, y, 6, 1);
};

/** Fondo estático de cada escena (lo que no se mueve). */
const SCENE: Record<SceneId, (c: Ctx, flag: string, n: number) => void> = {
  banquete: (c, flag) => {
    // Mesa larga con mantel, platos y copas, y un toldo con el color del reino.
    px(c, SHADOW, 9, 25, 38, 3);
    box(c, PAPER, 8, 18, 38, 5);
    px(c, '#d8cbb0', 8, 22, 38, 1);
    for (let k = 0; k < 7; k++) {
      px(c, k % 2 ? GOLD_L : '#d8dee2', 11 + k * 5, 17, 2, 2);
      px(c, INK, 11 + k * 5, 19, 2, 1);
    }
    px(c, ROOF, 24, 15, 6, 3); px(c, INK, 24, 14, 6, 1);
    px(c, WOOD_D, 9, 23, 1, 4); px(c, WOOD_D, 44, 23, 1, 4);
    pole(c, 4, 4, 22, flag);
    pole(c, 48, 4, 22, flag);
    px(c, INK, 5, 4, 44, 1);
    for (let k = 0; k < 10; k++) px(c, [flag, PAPER, GOLD_L][k % 3], 7 + k * 4, 5, 2, 2);
  },
  fiesta: (c, flag) => {
    px(c, INK, 2, 3, 50, 1);
    for (let k = 0; k < 12; k++) px(c, [flag, PAPER, RED, GOLD_L][k % 4], 3 + k * 4, 4 + (k % 2), 2, 3);
    tent(c, 4, 14, PAPER, flag);
    tent(c, 38, 14, PAPER, RED);
    // Hoguera en el centro.
    px(c, SHADOW, 22, 31, 10, 2);
    px(c, WOOD_D, 23, 29, 8, 2);
    px(c, INK, 22, 28, 10, 1);
  },
  feria: (c, flag) => {
    stall(c, 2, 8, RED);
    stall(c, 21, 6, flag);
    stall(c, 40, 9, BLUE);
    px(c, WOOD, 14, 26, 6, 3); px(c, INK, 13, 25, 8, 1); px(c, GOLD_L, 15, 25, 2, 1);
    px(c, WOOD, 33, 27, 5, 3); px(c, INK, 32, 26, 7, 1);
  },
  torneo: (c, flag) => {
    // Liza con valla, tribuna con toldos y banderas.
    px(c, WOOD_D, 3, 22, 48, 1);
    for (let k = 0; k < 48; k += 4) px(c, WOOD, 3 + k, 21, 1, 3);
    box(c, WOOD, 16, 6, 22, 5);
    for (let k = 0; k < 11; k++) px(c, k % 2 ? flag : PAPER, 16 + k * 2, 3, 2, 3);
    px(c, INK, 15, 2, 24, 1);
    pole(c, 4, 6, 15, flag);
    pole(c, 47, 6, 15, '#9b9b9b');
  },
  procesion: (c, flag) => {
    // Camino de la procesión con un estandarte dorado delante.
    px(c, '#d3c79a', 2, 22, 50, 5);
    px(c, 'rgba(120,100,70,0.25)', 2, 22, 50, 1);
    px(c, INK, 44, 4, 1, 20);
    box(c, GOLD_L, 41, 4, 7, 6);
    px(c, GOLD, 43, 6, 3, 2);
    px(c, flag, 41, 10, 7, 1);
  },
  propaganda: (c, flag) => {
    // Tablón de bandos y un estrado.
    box(c, WOOD, 6, 6, 18, 12);
    for (let k = 0; k < 3; k++) {
      box(c, PAPER, 8 + k * 5, 8, 3, 7);
      px(c, flag, 8 + k * 5, 8, 3, 2);
      px(c, INK, 8 + k * 5, 11, 3, 1);
    }
    px(c, WOOD_D, 9, 19, 1, 6); px(c, WOOD_D, 20, 19, 1, 6);
    box(c, WOOD, 32, 18, 14, 4);
    pole(c, 44, 4, 14, flag);
  },
  desfile: (c, flag) => {
    px(c, '#d3c79a', 2, 20, 50, 7);
    pole(c, 6, 3, 18, flag);
    pole(c, 46, 3, 18, flag);
  },
  leva: (c, flag) => {
    // Campamento de reclutas: tiendas, estandarte y armas en haces.
    tent(c, 3, 6, CANVAS_C);
    tent(c, 17, 4, CANVAS_C);
    tent(c, 31, 7, CANVAS_C);
    pole(c, 46, 2, 22, flag);
    for (let k = 0; k < 3; k++) px(c, INK, 9 + k * 2, 20, 1, 8);
  },
  saqueo: (c) => {
    // Casas quemadas.
    house(c, 6, 14, '#3a3a3a');
    house(c, 22, 12, ROOF_D);
    house(c, 37, 15, '#3a3a3a');
    px(c, '#2b2b2b', 8, 18, 5, 3);
    px(c, '#2b2b2b', 39, 19, 4, 3);
  },
  obras: (c) => {
    // Muro a medio levantar con andamios y una grúa de madera.
    px(c, SHADOW, 6, 30, 30, 2);
    box(c, STONE, 6, 18, 28, 11);
    for (let y = 20; y < 29; y += 3) px(c, STONE_D, 6, y, 28, 1);
    px(c, PAPER, 8, 14, 10, 4);
    px(c, INK, 7, 13, 12, 1);
    for (let k = 0; k < 4; k++) px(c, WOOD, 6 + k * 9, 8, 1, 12);
    px(c, WOOD, 6, 10, 28, 1);
    px(c, WOOD_D, 44, 4, 2, 26);
    px(c, INK, 43, 30, 4, 1);
    box(c, '#d8c9a0', 26, 31, 8, 3);
  },
  monumento: (c, flag) => {
    // Gran templo de columnas sobre escalinata (para siempre).
    px(c, SHADOW, 6, 33, 44, 2);
    px(c, INK, 4, 28, 46, 6);
    px(c, STONE, 5, 29, 44, 1); px(c, STONE_D, 5, 31, 44, 1); px(c, STONE, 5, 32, 44, 1);
    px(c, INK, 8, 12, 38, 16);
    px(c, PAPER, 9, 13, 36, 14);
    for (let k = 0; k < 7; k++) {
      px(c, STONE_D, 11 + k * 5, 14, 2, 13);
      px(c, INK, 11 + k * 5, 27, 2, 1);
    }
    px(c, INK, 6, 9, 42, 3);
    px(c, PAPER, 7, 10, 40, 1);
    // Frontón triangular, fila a fila.
    for (let r = 0; r < 7; r++) {
      const w = 40 - r * 6;
      px(c, INK, 27 - w / 2, 8 - r, w, 1);
      if (w > 4) px(c, PAPER, 28 - w / 2, 8 - r, w - 2, 1);
    }
    px(c, GOLD_L, 26, 4, 2, 2);
    pole(c, 26, 0, 3, flag);
  },
  inmigracion: (c, flag) => {
    // Casas nuevas en el pueblo que acoge gente.
    house(c, 4, 6);
    house(c, 17, 4, '#b0583a');
    house(c, 30, 7);
    px(c, WOOD, 44, 10, 1, 8); px(c, WOOD, 42, 12, 5, 1);
    pole(c, 46, 4, 14, flag);
  },
  emigracion: (c) => {
    // Casas vacías que dejan atrás.
    house(c, 4, 6, '#6d6255');
    house(c, 18, 8, '#6d6255');
    px(c, INK, 7, 11, 3, 1);
  },
  refugiados: (c) => {
    // Chozas y lonas remendadas.
    tent(c, 3, 8, '#9b8b70', '#7a6a58');
    tent(c, 18, 11, '#9b8b70');
    tent(c, 33, 7, '#a89878', '#7a6a58');
    px(c, WOOD_D, 25, 29, 6, 2); px(c, INK, 24, 28, 8, 1);
  },
  peste: (c) => {
    // Túmulos con estacas y un carro de difuntos.
    for (let k = 0; k < 4; k++) {
      px(c, INK, 4 + k * 7, 17, 6, 3);
      px(c, '#9b8b70', 5 + k * 7, 18, 4, 1);
      px(c, INK, 6 + k * 7, 11, 1, 6);
    }
    box(c, WOOD_D, 34, 20, 14, 5);
    px(c, INK, 35, 25, 3, 3); px(c, INK, 44, 25, 3, 3);
  },
  hambruna: (c) => {
    // Campo agostado y graneros vacíos.
    for (let y = 8; y < 26; y += 3) for (let x = 4; x < 32; x += 2) px(c, (x + y) % 4 ? '#b89a60' : '#9c7e48', x, y, 1, 2);
    box(c, WOOD, 38, 12, 10, 10);
    px(c, ROOF_D, 37, 9, 12, 3);
    px(c, INK, 41, 16, 4, 6);
  },
  mercado: (c, flag) => {
    stall(c, 4, 10, flag);
    stall(c, 22, 8, RED);
    px(c, WOOD, 38, 20, 7, 4); px(c, INK, 37, 19, 9, 1); px(c, GOLD_L, 39, 19, 2, 1); px(c, GREEN, 42, 19, 2, 1);
  },
  expedicion: (c, flag) => {
    // Embarcadero con un barco listo para partir.
    px(c, '#9fc4d8', 0, 24, 54, 12);
    px(c, 'rgba(240,248,245,0.7)', 6, 28, 10, 1);
    px(c, WOOD, 2, 21, 18, 3); px(c, INK, 2, 24, 18, 1);
    for (let k = 0; k < 4; k++) px(c, WOOD_D, 4 + k * 5, 24, 1, 5);
    px(c, INK, 24, 22, 22, 6); px(c, '#7a4a2a', 25, 23, 20, 3);
    px(c, INK, 34, 4, 1, 18);
    box(c, PAPER, 27, 6, 6, 12); box(c, PAPER, 36, 8, 6, 10);
    px(c, flag, 35, 3, 5, 2);
  },
  espionaje: (c) => {
    // Un callejón en sombra.
    px(c, 'rgba(30,26,38,0.35)', 4, 8, 44, 22);
    house(c, 6, 4, '#5e5a66');
    house(c, 36, 6, '#5e5a66');
  },
  conspiracion: (c) => {
    px(c, 'rgba(30,26,38,0.35)', 6, 8, 40, 22);
    // Mesa con un candil y un mapa.
    box(c, WOOD_D, 16, 18, 20, 5);
    px(c, PAPER, 19, 17, 8, 2);
    px(c, GOLD_L, 31, 15, 2, 3);
  },
};

/** Fondo estático de una escena de cerca (a la resolución de detalle). */
export function sceneTexture(scene: Phaser.Scene, id: SceneId, flag: string): string {
  return make(scene.textures, `mk-sc-${id}-${flag}`, SCENE_W, SCENE_H, (c) => SCENE[id]?.(c, flag, 0));
}

/** Gente y cosas que se mueven en las escenas (mismo estilo que la vida del mapa). */
export function agentTextures(scene: Phaser.Scene) {
  const tx = scene.textures;
  const clothes = ['#7a3a24', '#3f6fa0', '#5d7a3e', '#8a6440', '#6d4c7a', '#c9921e'];
  clothes.forEach((cl, n) => {
    for (const step of [0, 1]) {
      make(tx, `mk-p-${n}-${step}`, 7, 11, (c) => {
        px(c, INK, 2, 0, 3, 3);
        px(c, SKIN, 3, 1, 1, 1);
        px(c, INK, 1, 3, 5, 5);
        px(c, cl, 2, 3, 3, 4);
        px(c, INK, step ? 1 : 2, 8, 1, 3);
        px(c, INK, 4, 8, 1, step ? 2 : 3);
      });
    }
  });
  // Caminante con hatillo (migraciones) y encapuchado (espías, procesiones).
  for (const step of [0, 1]) {
    make(tx, `mk-bundle-${step}`, 9, 11, (c) => {
      px(c, INK, 2, 0, 3, 3); px(c, SKIN, 3, 1, 1, 1);
      px(c, INK, 1, 3, 5, 5); px(c, '#8a6440', 2, 3, 3, 4);
      px(c, INK, 5, 1, 4, 4); px(c, CANVAS_C, 6, 2, 2, 2);
      px(c, INK, step ? 1 : 2, 8, 1, 3); px(c, INK, 4, 8, 1, step ? 2 : 3);
    });
    make(tx, `mk-hood-${step}`, 7, 11, (c) => {
      px(c, INK, 1, 0, 5, 9); px(c, '#2b2b3b', 2, 1, 3, 7); px(c, '#1e1a26', 3, 2, 1, 1);
      px(c, INK, step ? 1 : 2, 9, 1, 2); px(c, INK, 4, 9, 1, step ? 1 : 2);
    });
    make(tx, `mk-monk-${step}`, 7, 11, (c) => {
      px(c, INK, 1, 0, 5, 9); px(c, '#6d6255', 2, 1, 3, 7); px(c, SKIN, 3, 2, 1, 1);
      px(c, INK, step ? 1 : 2, 9, 1, 2); px(c, INK, 4, 9, 1, step ? 1 : 2);
    });
    make(tx, `mk-soldier-${step}`, 7, 14, (c) => {
      px(c, INK, 5, 0, 1, 13); px(c, '#d8dee2', 5, 0, 1, 2);
      px(c, INK, 1, 3, 3, 3); px(c, '#9b9b9b', 2, 3, 1, 1);
      px(c, INK, 0, 6, 5, 5); px(c, '#8a1f2b', 1, 6, 3, 4);
      px(c, INK, step ? 0 : 1, 11, 1, 3); px(c, INK, 3, 11, 1, step ? 2 : 3);
    });
    make(tx, `mk-knight-${step}`, 14, 14, (c) => {
      px(c, INK, 5, 0, 3, 3); px(c, '#9b9b9b', 6, 1, 1, 1);
      px(c, INK, 4, 3, 5, 4); px(c, '#9b9b9b', 5, 3, 3, 3);
      px(c, INK, 1, 6, 12, 5); px(c, '#6e4a2e', 2, 7, 10, 3);
      px(c, INK, 11, 4, 3, 4);
      px(c, '#d8dee2', 8, 4, 6, 1);
      px(c, INK, step ? 2 : 3, 11, 1, 3); px(c, INK, step ? 11 : 10, 11, 1, 3);
    });
    make(tx, `mk-cart-${step}`, 24, 12, (c) => {
      px(c, INK, 0, 2, 10, 7); px(c, '#8a6440', 1, 3, 8, 4); px(c, GOLD_L, 1, 1, 8, 3);
      px(c, INK, 2, 8, 3, 3); px(c, INK, 6, 8, 3, 3);
      px(c, '#5a3e26', 10, 5, 4, 1);
      px(c, INK, 13, 2, 9, 6); px(c, '#a07a4a', 14, 3, 7, 4); px(c, PAPER, 20, 2, 2, 1);
      px(c, INK, step ? 14 : 15, 8, 1, 3); px(c, INK, step ? 20 : 19, 8, 1, 3);
    });
  }
  // Llamas y humo (dos fotogramas) y un chispazo de fuegos artificiales.
  for (const f of [0, 1]) {
    make(tx, `mk-fire-${f}`, 7, 9, (c) => {
      px(c, '#c8502e', 1, 3 + f, 5, 6 - f);
      px(c, GOLD_L, 2, 5, 3, 4);
      px(c, '#fff1a8', 3, 6 + f, 1, 2);
      px(c, '#c8502e', f ? 1 : 4, 1, 2, 2);
    });
  }
  make(tx, 'mk-smoke', 4, 4, (c) => {
    px(c, 'rgba(110,110,110,0.75)', 1, 0, 2, 4);
    px(c, 'rgba(110,110,110,0.75)', 0, 1, 4, 2);
  });
  make(tx, 'mk-miasma', 4, 4, (c) => {
    px(c, 'rgba(110,140,70,0.7)', 1, 0, 2, 4);
    px(c, 'rgba(110,140,70,0.7)', 0, 1, 4, 2);
  });
  make(tx, 'mk-spark', 1, 1, (c) => px(c, '#ffffff', 0, 0));
}
