import { getLiveSyncOverrides } from '../server/syncOverrides.mjs';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=60');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Use GET.' });
    return;
  }

  try {
    const data = await getLiveSyncOverrides();
    res.status(200).json(data);
  } catch (err) {
    console.error('[api/sync-overrides] error:', err);
    res.status(500).json({ overrides: {}, source: 'error' });
  }
}
