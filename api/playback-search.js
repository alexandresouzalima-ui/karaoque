import { searchStudioPlaybackCandidates } from '../server/playbackSearch.mjs';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const query = req.query ?? {};
    const title = String(query.title ?? '').trim();
    const artist = String(query.artist ?? '').trim();
    const durParam = Number(query.duration ?? '0');
    const refDuration = Number.isFinite(durParam) && durParam >= 60 ? durParam : undefined;

    if (!title) {
      res.status(400).json({ candidates: [] });
      return;
    }

    const candidates = await searchStudioPlaybackCandidates(title, artist, refDuration);
    res.status(200).json({ candidates });
  } catch (err) {
    console.error('[api/playback-search] error:', err);
    res.status(500).json({ candidates: [] });
  }
}
