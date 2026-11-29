import { defineConfig } from 'vite';

const target = `http://localhost:${process.env.PORT || 3000}`;

export default defineConfig({
  server: {
    port: 5173,
    // En desarrollo Vite reenvía al servidor de juego.
    proxy: {
      '/api': target,
      '/auth': target,
      '/socket.io': { target, ws: true },
    },
  },
  // Sin vaciar dist: la web no se queda sin página mientras se compila (clean-dist.mjs limpia lo viejo).
  build: { outDir: 'dist', emptyOutDir: false, chunkSizeWarningLimit: 1600 }, // Phaser pesa ~1.2 MB
});
