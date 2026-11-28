import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error ESM shared helper without .d.ts
import { searchStudioPlaybackCandidates } from './server/playbackSearch.mjs';

function studioPlaybackPlugin(): Plugin {
  return {
    name: 'karaoque-studio-playback-api',
    configureServer(server) {
      server.middlewares.use('/api/playback-search', async (req, res) => {
        try {
          const url = new URL(req.url ?? '', 'http://localhost');
          const title = (url.searchParams.get('title') ?? '').trim();
          const artist = (url.searchParams.get('artist') ?? '').trim();
          const durParam = Number(url.searchParams.get('duration') ?? '0');
          const refDuration = Number.isFinite(durParam) && durParam >= 60 ? durParam : undefined;

          if (!title) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ candidates: [] }));
            return;
          }

          const candidates = await searchStudioPlaybackCandidates(title, artist, refDuration);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ candidates }));
        } catch (err) {
          console.error('[playback-search] error:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ candidates: [] }));
        }
      });
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), studioPlaybackPlugin()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api/itunes': {
        target: 'https://itunes.apple.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/itunes/, ''),
      },
    },
  },
});
