import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchStudioPlaybackCandidates } from './server/playbackSearch.mjs';
import { submitSyncReport } from './server/syncReport.mjs';
import { getLiveSyncOverrides } from './server/syncOverrides.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host || 'localhost'}`);

    if (reqUrl.pathname === '/api/playback-search') {
      const title = (reqUrl.searchParams.get('title') ?? '').trim();
      const artist = (reqUrl.searchParams.get('artist') ?? '').trim();
      const durParam = Number(reqUrl.searchParams.get('duration') ?? '0');
      const refDuration = Number.isFinite(durParam) && durParam >= 60 ? durParam : undefined;
      if (!title) {
        sendJson(res, 400, { candidates: [] });
        return;
      }
      const candidates = await searchStudioPlaybackCandidates(title, artist, refDuration);
      sendJson(res, 200, { candidates });
      return;
    }

    if (reqUrl.pathname === '/api/sync-overrides') {
      const data = await getLiveSyncOverrides();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=15',
      });
      res.end(JSON.stringify(data));
      return;
    }

    if (reqUrl.pathname === '/api/sync-report') {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Use POST.' });
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      const payload = raw ? JSON.parse(raw) : {};
      const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
        .split(',')[0]
        .trim();
      const result = await submitSyncReport(payload, { clientIp });
      sendJson(res, result.status, result.body);
      return;
    }

    if (reqUrl.pathname === '/api/itunes/search') {
      const upstream = await fetch(`https://itunes.apple.com/search${reqUrl.search}`);
      const body = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(body);
      return;
    }

    // Serve static files from dist/
    const safePath = path.normalize(reqUrl.pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
    } catch {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || filePath.endsWith('sw.js') ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    res.end(content);
  } catch (err) {
    console.error('[server] error:', err);
    sendJson(res, 500, { error: 'Internal server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`KaraOque? server listening on http://0.0.0.0:${PORT}`);
});
