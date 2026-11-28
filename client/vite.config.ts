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
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1600 }, // Phaser pesa ~1.2 MB
});
