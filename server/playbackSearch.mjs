import yts from 'yt-search';

const cache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 30;

const OFFICIAL_LABEL_REGEX =
  /\b(mk music|som livre|todah music|musile|sony music|universal music|warner music|central gospel|onimusic|graca music|deck|biscoito fino|vevo|canção nova|cancao nova|line records|mkmusic|diante do trono|gravadora)\b/;

const TRUSTED_KARAOKE_CHANNELS_REGEX =
  /\b(sing king|karafun|karaoke version|stingray karaoke|zoom karaoke|cc karaoke|mr entertainer|karaoke instrumental)\b/;

const HARD_REJECT_REGEX =
  /\b(pot[\s-]?pourri|medley|coletanea|album completo|full album|megamix|sequencia de|melhores de|top \d+|1 hora|30 minutos|tutorial|aula|como tocar|cifra|chord|lesson|react|reagindo|entrevista|podcast|making of|slowed|sped up|speed up|nightcore|8d|reverb|lofi|lo-fi|8 bit|8-bit|chiptune|midi|caixinha|music box|ninar)\b/;

const LIVE_VERSION_REGEX =
  /\b(ao vivo|live|acustico|acustica|unplugged|dvd|show|gravacao|turne|tour|pocket|session)\b/;

const PLAYBACK_INDICATOR_REGEX =
  /\b(playback|karaoke|instrumental|backing track|sem voz|multitrack|off vocal|minus one|sing king|karafun)\b/;

const KEY_CHANGE_REGEX =
  /\b(tom feminino|tom masculino|versao feminina|versao masculina|subiu|baixou|meio tom|[+-]\s*\d+\s*t(?:om|ons)?|key change|lower key|higher key|female key|male key|tom acima|tom abaixo)\b/;

const SOLO_INSTRUMENT_REGEX =
  /\b(piano|violao|guitarra|ukulele|flauta|sax|saxofone|violino|harpa|organ|orgao|bateria|baixo|drum cover|bass cover|guitar cover|fingerstyle|teclado solo)\b/;

const LYRICS_OVERLAY_REGEX =
  /\b(legendado|fundo preto|com legenda|com letra|canal|inscreva|letra na tela|karaoke com letra)\b/;

export function normalizeStr(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectPlaybackFlags(title, author, targetArtist) {
  const normTitle = normalizeStr(title);
  const normAuthor = normalizeStr(author);
  const normCombined = `${normTitle} ${normAuthor}`;
  const normTargetArtist = normalizeStr((targetArtist || '').split('&')[0] ?? targetArtist);

  const isArtistChannel =
    (normTargetArtist.length > 2 && normAuthor.includes(normTargetArtist)) ||
    normAuthor.endsWith('- topic') ||
    normAuthor.endsWith('topic');
  const isOfficialLabel = OFFICIAL_LABEL_REGEX.test(normAuthor);
  const isOfficial = isArtistChannel || isOfficialLabel;
  const isLive = LIVE_VERSION_REGEX.test(normCombined);
  const hasLyricsOverlay = LYRICS_OVERLAY_REGEX.test(normTitle);
  const hasPlaybackWord = PLAYBACK_INDICATOR_REGEX.test(normCombined);
  const hasKeyChange = KEY_CHANGE_REGEX.test(normTitle);

  return {
    isOfficial,
    isArtistChannel,
    isLive,
    hasLyricsOverlay,
    hasPlaybackWord,
    hasKeyChange,
  };
}

export function scorePlaybackCandidate(
  title,
  author,
  seconds,
  targetTitle,
  targetArtist,
  refDuration,
) {
  const normTitle = normalizeStr(title);
  const normAuthor = normalizeStr(author);
  const norm = `${normTitle} ${normAuthor}`;
  const normTargetTitle = normalizeStr(String(targetTitle ?? '').replace(/\(.*?\)/g, ''));
  const normTargetArtist = normalizeStr((targetArtist || '').split('&')[0] ?? targetArtist);
  const targetWantsLive = LIVE_VERSION_REGEX.test(normalizeStr(targetTitle));

  const flags = detectPlaybackFlags(title, author, targetArtist);
  let score = 0;

  // 1. Must strongly match target song title
  if (normTargetTitle.length >= 2 && normTitle.includes(normTargetTitle)) {
    score += 36;
  } else {
    const words = normTargetTitle.split(/\s+/).filter((w) => w.length > 2);
    const hits = words.filter((w) => normTitle.includes(w)).length;
    const ratio = words.length > 0 ? hits / words.length : 0;
    if (ratio >= 0.75) score += 24;
    else if (ratio >= 0.5) score += 10;
    else score -= 45; // Likely a different song!
  }

  // 2. Artist presence
  if (normTargetArtist.length > 2 && norm.includes(normTargetArtist)) {
    score += 18;
  } else if (normTargetArtist.length > 2) {
    const artistWords = normTargetArtist.split(/\s+/).filter((w) => w.length > 2);
    const artistHits = artistWords.filter((w) => norm.includes(w)).length;
    if (artistWords.length > 0 && artistHits / artistWords.length >= 0.5) {
      score += 10;
    } else {
      score -= 14;
    }
  }

  // 3. Strictly require instrumental/playback/karaoke signal (never accidental vocal music video)
  if (flags.hasPlaybackWord) {
    score += 34;
  } else {
    score -= 95;
  }

  // 4. MASSIVE priority for Official Artist / Topic / Official Record Label Studio Playbacks!
  // Official studio playbacks come from the exact same multitrack master as Spotify/LRCLIB
  // with ZERO YouTube channel intros and exact millisecond alignment!
  if (flags.isOfficial && flags.hasPlaybackWord && !flags.hasKeyChange) {
    score += flags.isArtistChannel ? 64 : 52;
  } else if (TRUSTED_KARAOKE_CHANNELS_REGEX.test(normAuthor)) {
    score += 16;
  }

  if (/\b(original|versao original|studio|estudio|oficial|official|tom original|multitrack)\b/.test(normTitle)) {
    score += 18;
  }

  // 5. Penalize fan videos with burned-in lyrics / channel intro banners (often 5-15s off!)
  if (flags.hasLyricsOverlay && !flags.isOfficial) {
    score -= 18;
  }

  // 6. Heavy penalties for alternate keys, covers, live/acoustic, extended/radio edits, solo instruments
  if (flags.hasKeyChange) {
    score -= 48;
  }
  if (SOLO_INSTRUMENT_REGEX.test(normTitle)) {
    score -= 58;
  }
  if (/\b(cover|tributo|tribute|remix|mashup|extended|estendida|curta|short|radio edit|ai cover|ia)\b/.test(normTitle)) {
    score -= 52;
  }
  if (!targetWantsLive && flags.isLive) {
    score -= 52;
  } else if (targetWantsLive && flags.isLive) {
    score += 14;
  }

  // 7. Strict duration closeness to the studio master (HUGE predictor of exact sync!)
  if (refDuration && refDuration >= 60) {
    const diff = Math.abs(seconds - refDuration);
    if (diff <= 2) score += 54;
    else if (diff <= 4) score += 42;
    else if (diff <= 7) score += 28;
    else if (diff <= 12) score += 12;
    else if (diff <= 20) score -= 14;
    else if (diff <= 35) score -= 38;
    else score -= 62;
  }

  return { score, flags };
}

async function runSafeYts(query) {
  try {
    const result = await yts(query);
    return result?.videos ?? [];
  } catch {
    return [];
  }
}

export async function searchStudioPlaybackCandidates(title, artist, refDuration) {
  const cleanTitle = String(title ?? '').trim();
  const cleanArtist = String(artist ?? '').trim();
  if (!cleanTitle) return [];

  const validRefDur =
    Number.isFinite(refDuration) && refDuration >= 60 ? Math.round(refDuration) : undefined;

  const cacheKey = `${normalizeStr(cleanTitle)}::${normalizeStr(cleanArtist)}::${validRefDur ?? 0}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const shortArtist = (cleanArtist.split('&')[0] ?? cleanArtist).split(',')[0]?.trim() ?? '';
  const queryBase = `${cleanTitle} ${shortArtist}`.trim();
  const titleAllowsMedley = /\b(pot[\s-]?pourri|medley)\b/i.test(cleanTitle);

  // Run 2 complementary studio playback searches in parallel:
  // 1) Brazilian official studio playbacks ("playback oficial")
  // 2) Clean studio instrumentals / international karaoke ("instrumental karaoke")
  const [resOfficial, resInstrumental] = await Promise.all([
    runSafeYts(`${queryBase} playback oficial`),
    runSafeYts(`${queryBase} instrumental karaoke`),
  ]);

  let rawVideos = [...resOfficial, ...resInstrumental];
  if (rawVideos.length === 0) {
    // Transient YouTube scrape retry with clean simplified karaoke query
    rawVideos = await runSafeYts(`${queryBase} karaoke`);
  }
  const scored = [];
  const seen = new Set();

  for (const v of rawVideos) {
    if (!v?.videoId || seen.has(v.videoId)) continue;
    seen.add(v.videoId);

    const secs = v.duration?.seconds ?? v.seconds ?? 0;
    // Strictly FULL songs only (>= 65s, <= 10 min) — zero 30s clips or full albums!
    if (secs < 65 || secs > 600) continue;

    const normVideoTitle = normalizeStr(v.title);
    if (!titleAllowsMedley && HARD_REJECT_REGEX.test(normVideoTitle)) {
      continue;
    }

    const authorName = v.author?.name ?? '';
    const { score, flags } = scorePlaybackCandidate(
      v.title,
      authorName,
      secs,
      cleanTitle,
      cleanArtist,
      validRefDur,
    );

    // Never return non-playback vocal videos or completely mismatched items
    if (!flags.hasPlaybackWord && score < 20) continue;

    scored.push({
      videoId: v.videoId,
      title: v.title,
      author: authorName,
      seconds: secs,
      thumbnail: v.thumbnail,
      score,
      isOfficial: flags.isOfficial,
      isLive: flags.isLive,
      hasLyricsOverlay: flags.hasLyricsOverlay,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 8);
  if (top.length > 0) {
    cache.set(cacheKey, { ts: Date.now(), data: top });
  }
  return top;
}
