import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_OVERRIDES_PATH = path.resolve(__dirname, '../src/data/songSyncOverrides.json');
const DEFAULT_GITHUB_REPO = 'alexandresouzalima-ui/karaoque';
const CACHE_TTL_MS = 15 * 1000;

let cachedResult = null;

async function readLocalOverrides() {
  try {
    const raw = await fs.readFile(LOCAL_OVERRIDES_PATH, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    const text = await res.text();
    const parsed = JSON.parse(text || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveSyncOverrides({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedResult && now - cachedResult.ts < CACHE_TTL_MS) {
    return cachedResult.payload;
  }

  const localFallback = await readLocalOverrides();

  // In local dev / non-Vercel mode, serve the local file immediately so edits apply live
  if (process.env.VERCEL !== '1' && process.env.FORCE_REMOTE_OVERRIDES !== '1') {
    const payload = {
      overrides: localFallback,
      source: 'local',
      fetchedAt: new Date(now).toISOString(),
    };
    cachedResult = { ts: now, payload };
    return payload;
  }

  const repoFull = (process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  const [owner, repo] = repoFull.split('/');
  const token = (process.env.GITHUB_TOKEN || process.env.KARAOQUE_GITHUB_TOKEN || '').trim();

  let remote = null;
  let source = 'bundled';

  if (owner && repo) {
    // 1. GitHub Contents API with raw media type -> zero CDN lag right after auto-merge!
    const apiHeaders = {
      Accept: 'application/vnd.github.raw+json',
      'User-Agent': 'KaraOque-LiveOverrides/1.0',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    remote = await fetchJsonWithTimeout(
      `https://api.github.com/repos/${owner}/${repo}/contents/src/data/songSyncOverrides.json?ref=main`,
      apiHeaders,
    );
    if (remote) {
      source = 'github_api';
    } else {
      // 2. Fallback to raw.githubusercontent.com
      remote = await fetchJsonWithTimeout(
        `https://raw.githubusercontent.com/${owner}/${repo}/main/src/data/songSyncOverrides.json`,
        { 'User-Agent': 'KaraOque-LiveOverrides/1.0' },
      );
      if (remote) source = 'github_raw';
    }
  }

  const merged = { ...localFallback, ...(remote ?? {}) };
  const payload = {
    overrides: merged,
    source,
    fetchedAt: new Date(now).toISOString(),
  };
  cachedResult = { ts: now, payload };
  return payload;
}
