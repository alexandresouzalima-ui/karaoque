export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=7200');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    const params = new URLSearchParams();
    const query = req.query ?? {};
    for (const [k, v] of Object.entries(query)) {
      if (Array.isArray(v)) {
        v.forEach((item) => params.append(k, String(item)));
      } else if (v !== undefined) {
        params.set(k, String(v));
      }
    }

    const upstream = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
    if (!upstream.ok) {
      res.status(upstream.status).json({ results: [] });
      return;
    }

    const data = await upstream.json();
    res.status(200).json(data);
  } catch (err) {
    console.error('[api/itunes] error:', err);
    res.status(500).json({ results: [] });
  }
}
