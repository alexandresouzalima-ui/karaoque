import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error ESM shared helper without .d.ts
import { searchStudioPlaybackCandidates } from './server/playbackSearch.mjs';
// @ts-expect-error ESM shared helper without .d.ts
import { submitSyncReport } from './server/syncReport.mjs';
// @ts-expect-error ESM shared helper without .d.ts
import { getLiveSyncOverrides } from './server/syncOverrides.mjs';

function studioPlaybackPlugin(): Plugin {
  return {
    name: 'karaoque-studio-playback-api',
    configureServer(server) {
      server.middlewares.use('/api/sync-overrides', async (_req, res) => {
        try {
          const data = await getLiveSyncOverrides({ forceRefresh: true });
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(data));
        } catch (err) {
          console.error('[sync-overrides] error:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ overrides: {}, source: 'error' }));
        }
      });

      server.middlewares.use('/api/sync-report', async (req, res) => {
        try {
          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.end();
            return;
          }
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Use POST.' }));
            return;
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          const payload = raw ? JSON.parse(raw) : {};
          const result = await submitSyncReport(payload, {
            clientIp: req.socket?.remoteAddress || 'localhost',
          });
          res.statusCode = result.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(result.body));
        } catch (err) {
          console.error('[sync-report] error:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Erro interno ao enviar alerta.' }));
        }
      });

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
