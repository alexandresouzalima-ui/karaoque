import yts from 'yt-search';

const cache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 30;

export function normalizeStr(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function scorePlaybackCandidate(
  title,
  author,
  seconds,
  targetTitle,
  targetArtist,
  refDuration,
) {
  const norm = normalizeStr(`${title} ${author}`);
  const normTitle = normalizeStr(title);
  const normTargetTitle = normalizeStr(targetTitle);
  const normTargetArtist = normalizeStr((targetArtist || '').split('&')[0] ?? targetArtist);

  let score = 0;

  // Must match target title strongly
  if (normTitle.includes(normTargetTitle)) score += 32;
  else {
    const words = normTargetTitle.split(/\s+/).filter((w) => w.length > 2);
    const hits = words.filter((w) => normTitle.includes(w)).length;
    score += words.length > 0 ? Math.round((hits / words.length) * 24) : 0;
  }

  if (normTargetArtist.length > 2 && norm.includes(normTargetArtist)) {
    score += 14;
  }

  // HUGE priority for Official Artist Studio Playbacks (e.g. "Cassiane - 500 Graus (Playback)" or "- Topic")
  // because official artist playbacks have ZERO YouTube channel intros and exact studio duration!
  const normAuthor = normalizeStr(author);
  const isOfficialArtistChannel =
    (normTargetArtist.length > 2 && normAuthor.includes(normTargetArtist)) ||
    normAuthor.endsWith('- topic') ||
    normAuthor.endsWith('topic');
  if (isOfficialArtistChannel && /\b(playback|karaoke|instrumental)\b/.test(normTitle)) {
    score += 48;
  }

  // Strongly prioritize real studio karaoke / instrumental playbacks
  if (/\b(playback|karaoke|instrumental|backing track|sem voz|multitrack)\b/.test(norm)) {
    score += 34;
  }
  if (/\b(original|versao original|studio|estudio|oficial|tom original|hd|hq)\b/.test(norm)) {
    score += 20;
  }
  if (/\b(karaoke|playback|sing king|karafun|cantar|sing)\b/.test(normAuthor)) {
    score += 10;
  }
  // Slightly penalize fan-made "com legenda / fundo preto" videos which often add a 4-8s channel intro!
  if (/\b(legendado|fundo preto|com legenda|canal|inscreva)\b/.test(norm)) {
    score -= 14;
  }

  // Strongly penalize solo piano/midi/acoustic/remix/tutorials/live versions
  if (/\b(piano|violao|guitarra|ukulele|flauta|sax|saxofone|violino|harpa|organ|orgao)\b/.test(norm)) {
    score -= 38;
  }
  if (/\b(midi|8 bit|8-bit|chiptune|synth|sintetizador|lofi|lo-fi|box|caixinha)\b/.test(norm)) {
    score -= 45;
  }
  if (/\b(tutorial|aula|como tocar|cifra|chord|lesson|slowed|sped up|nightcore|remix|8d)\b/.test(norm)) {
    score -= 42;
  }
  if (/\b(ao vivo|live|acustico|unplugged|cover)\b/.test(norm)) {
    score -= 18;
  }

  // Duration closeness to the studio original (crucial for lyrics sync!)
  if (refDuration && refDuration >= 60) {
    const diff = Math.abs(seconds - refDuration);
    if (diff <= 8) score += 36;
    else if (diff <= 16) score += 24;
    else if (diff <= 30) score += 12;
    else if (diff > 55) score -= 22;
  }

  return score;
}

export async function searchStudioPlaybackCandidates(title, artist, refDuration) {
  const cleanTitle = String(title ?? '').trim();
  const cleanArtist = String(artist ?? '').trim();
  if (!cleanTitle) return [];

  const validRefDur =
    Number.isFinite(refDuration) && refDuration >= 60 ? refDuration : undefined;

  const cacheKey = `${normalizeStr(cleanTitle)}::${normalizeStr(cleanArtist)}::${validRefDur ?? 0}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const primaryQuery = `${cleanTitle} ${cleanArtist} playback karaoke original`.trim();
  const searchResult = await yts(primaryQuery);
  const rawVideos = searchResult.videos ?? [];

  const scored = [];
  const seen = new Set();

  for (const v of rawVideos) {
    if (!v.videoId || seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const secs = v.duration?.seconds ?? v.seconds ?? 0;
    // Strictly FULL songs only (>= 65s, <= 10 min) — zero 30s clips!
    if (secs < 65 || secs > 600) continue;

    const authorName = v.author?.name ?? '';
    const s = scorePlaybackCandidate(
      v.title,
      authorName,
      secs,
      cleanTitle,
      cleanArtist,
      validRefDur,
    );
    scored.push({
      videoId: v.videoId,
      title: v.title,
      author: authorName,
      seconds: secs,
      thumbnail: v.thumbnail,
      score: s,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 5);
  cache.set(cacheKey, { ts: Date.now(), data: top });
  return top;
}
