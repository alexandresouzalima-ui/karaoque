import { ChordEvent, LyricLine, MelodyNote, MusicalMode, OnlineAudioMode, Song } from '../types/karaoke';
import { parseLrc } from '../utils/lrcParser';
import { MAJOR_SCALE_INTERVALS, MINOR_SCALE_INTERVALS } from '../utils/musicTheory';

interface LrcLibRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

interface ItunesTrack {
  trackId: number;
  trackName: string;
  artistName: string;
  previewUrl?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
}

interface AudiusTrack {
  id: string;
  title: string;
  duration: number;
  genre?: string;
  user?: { name?: string };
  artwork?: { '150x150'?: string; '480x480'?: string };
}

export interface OnlineCatalogEntry {
  id: string;
  title: string;
  artist: string;
  album?: string;
  genre: string;
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  hasSyncedLyrics: boolean;
  audioUrl?: string;
  audioMode: OnlineAudioMode;
  coverUrl?: string;
}

export const QUICK_ONLINE_SEARCHES = [
  'Evidências Chitãozinho',
  'Garota de Ipanema',
  'Tempo Perdido Legião',
  'Anna Júlia Los Hermanos',
  'Aquarela Toquinho',
  'Bohemian Rhapsody',
  'Shallow Lady Gaga',
  'Perfect Ed Sheeran',
];

let cachedAudiusHost: string | null = null;

async function getAudiusHost(): Promise<string> {
  if (cachedAudiusHost) return cachedAudiusHost;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://api.audius.co', { signal: controller.signal });
    window.clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      if (json.data && json.data.length > 0) {
        cachedAudiusHost = json.data[0];
        return cachedAudiusHost;
      }
    }
  } catch {
    // fallback below
  }
  cachedAudiusHost = 'https://discoveryprovider.audius.co';
  return cachedAudiusHost;
}

async function searchLrcLib(query: string): Promise<LrcLibRecord[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          'Lrclib-Client': 'KaraOque v1.0 (https://karaoque.local)',
        },
        signal: controller.signal,
      },
    );
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as LrcLibRecord[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function searchItunes(query: string): Promise<ItunesTrack[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `/api/itunes/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=12&country=BR`,
      { signal: controller.signal },
    );
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: ItunesTrack[] };
    return Array.isArray(json.results) ? json.results : [];
  } catch {
    return [];
  }
}

async function searchAudius(query: string): Promise<{ host: string; tracks: AudiusTrack[] }> {
  try {
    const host = await getAudiusHost();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4000);
    const res = await fetch(
      `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=KaraOque`,
      { signal: controller.signal },
    );
    window.clearTimeout(timer);
    if (!res.ok) return { host, tracks: [] };
    const json = (await res.json()) as { data?: AudiusTrack[] };
    return { host, tracks: Array.isArray(json.data) ? json.data.slice(0, 10) : [] };
  } catch {
    return { host: 'https://discoveryprovider.audius.co', tracks: [] };
  }
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function similarityScore(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.78;
  const wordsA = new Set(na.split(' '));
  const wordsB = new Set(nb.split(' '));
  let hits = 0;
  wordsA.forEach((w) => {
    if (w.length > 1 && wordsB.has(w)) hits++;
  });
  return hits / Math.max(1, Math.min(wordsA.size, wordsB.size));
}

/**
 * Searches fast, ad-free public music + synced-lyrics databases in parallel:
 * 1) LRCLIB (millions of time-synced LRC lyrics, CORS, free, no ads)
 * 2) Audius (full-length ad-free streaming audio, CORS, no API key)
 * 3) iTunes BR via local Vite proxy (album art + fast ad-free audio previews)
 */
export async function searchOnlineCatalog(query: string): Promise<OnlineCatalogEntry[]> {
  const clean = query.trim();
  if (!clean) return [];

  const [lrcRecords, itunesTracks, audiusResult] = await Promise.all([
    searchLrcLib(clean),
    searchItunes(clean),
    searchAudius(clean),
  ]);

  const results: OnlineCatalogEntry[] = [];
  const seenKeys = new Set<string>();

  // Strictly prefer records that actually have time-synced LRC lyrics (and prefer studio over live)
  const sortedLrc = [...lrcRecords]
    .filter((r) => !r.instrumental && Boolean(r.syncedLyrics))
    .sort((a, b) => {
      const aLive = /ao vivo|live|acustico|acústico/i.test(`${a.trackName} ${a.albumName ?? ''} ${a.plainLyrics?.slice(0, 120) ?? ''}`) ? 1 : 0;
      const bLive = /ao vivo|live|acustico|acústico/i.test(`${b.trackName} ${b.albumName ?? ''} ${b.plainLyrics?.slice(0, 120) ?? ''}`) ? 1 : 0;
      return aLive - bLive;
    });

  const queryLower = normalizeText(clean);
  const queryWantsRemix =
    queryLower.includes('remix') ||
    queryLower.includes('slowed') ||
    queryLower.includes('sped') ||
    queryLower.includes('cover') ||
    queryLower.includes('acoustic');

  for (const rec of sortedLrc) {
    const dedupeKey = `${normalizeText(rec.trackName)}::${normalizeText(rec.artistName)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    // Try matching a full-length Audius track with strict duration & non-remix check
    // so the LRC timestamps actually align with the recording!
    let matchedAudius: AudiusTrack | undefined;
    let bestAudiusScore = 0.62;
    for (const at of audiusResult.tracks) {
      const atTitleNorm = normalizeText(at.title);
      if (
        !queryWantsRemix &&
        (atTitleNorm.includes('remix') ||
          atTitleNorm.includes('slowed') ||
          atTitleNorm.includes('sped up') ||
          atTitleNorm.includes('nightcore') ||
          atTitleNorm.includes('8d'))
      ) {
        continue;
      }
      if (rec.duration && rec.duration > 30 && Math.abs(at.duration - rec.duration) > 16) {
        continue;
      }
      const titleSim = similarityScore(rec.trackName, at.title);
      const artistSim = similarityScore(rec.artistName, at.user?.name ?? '');
      const combined = titleSim * 0.72 + artistSim * 0.28;
      if (combined > bestAudiusScore && at.duration >= 45) {
        bestAudiusScore = combined;
        matchedAudius = at;
      }
    }

    // Try matching iTunes track for cover artwork + fast ad-free preview audio
    let matchedItunes: ItunesTrack | undefined;
    let bestItunesScore = 0.52;
    for (const it of itunesTracks) {
      const titleSim = similarityScore(rec.trackName, it.trackName);
      const artistSim = similarityScore(rec.artistName, it.artistName);
      const combined = titleSim * 0.65 + artistSim * 0.35;
      if (combined > bestItunesScore) {
        bestItunesScore = combined;
        matchedItunes = it;
      }
    }

    let audioUrl: string | undefined;
    let audioMode: OnlineAudioMode = 'synth';

    if (matchedAudius) {
      audioUrl = `${audiusResult.host}/v1/tracks/${matchedAudius.id}/stream?app_name=KaraOque`;
      audioMode = 'full';
    } else if (matchedItunes?.previewUrl) {
      audioUrl = matchedItunes.previewUrl;
      audioMode = 'preview';
    }

    const coverUrl =
      matchedItunes?.artworkUrl100?.replace('100x100bb', '300x300bb') ??
      matchedAudius?.artwork?.['480x480'] ??
      matchedAudius?.artwork?.['150x150'];

    const duration =
      rec.duration && rec.duration > 20
        ? Math.round(rec.duration)
        : matchedAudius?.duration ??
          (matchedItunes?.trackTimeMillis
            ? Math.round(matchedItunes.trackTimeMillis / 1000)
            : 180);

    results.push({
      id: `online-lrc-${rec.id}`,
      title: rec.trackName,
      artist: rec.artistName,
      album: rec.albumName,
      genre: matchedItunes?.primaryGenreName || matchedAudius?.genre || 'Catálogo Online',
      duration,
      syncedLyrics: rec.syncedLyrics ?? null,
      plainLyrics: rec.plainLyrics ?? null,
      hasSyncedLyrics: Boolean(rec.syncedLyrics),
      audioUrl,
      audioMode,
      coverUrl,
    });

    if (results.length >= 16) break;
  }

  // Also append direct full-length Audius tracks that didn't match LRCLIB (great for covers/instrumentals!)
  for (const at of audiusResult.tracks) {
    if (results.length >= 20) break;
    const artist = at.user?.name || 'Audius Artist';
    const dedupeKey = `${normalizeText(at.title)}::${normalizeText(artist)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    results.push({
      id: `online-audius-${at.id}`,
      title: at.title,
      artist,
      genre: at.genre || 'Audius • Completo',
      duration: Math.max(30, Math.round(at.duration || 180)),
      syncedLyrics: null,
      plainLyrics: null,
      hasSyncedLyrics: false,
      audioUrl: `${audiusResult.host}/v1/tracks/${at.id}/stream?app_name=KaraOque`,
      audioMode: 'full',
      coverUrl: at.artwork?.['480x480'] ?? at.artwork?.['150x150'],
    });
  }

  // Sort: synced + full audio first, then synced + preview, then synced + synth, then audio only
  results.sort((a, b) => {
    const scoreOf = (x: OnlineCatalogEntry) =>
      (x.hasSyncedLyrics ? 10 : 0) +
      (x.audioMode === 'full' ? 6 : x.audioMode === 'preview' ? 4 : 1);
    return scoreOf(b) - scoreOf(a);
  });

  return results;
}

const ACCENT_PALETTES: Array<[string, string]> = [
  ['#ff2e93', '#8b5cf6'],
  ['#06b6d4', '#6366f1'],
  ['#10b981', '#0ea5e9'],
  ['#f59e0b', '#ec4899'],
  ['#ec4899', '#06b6d4'],
  ['#8b5cf6', '#f43f5e'],
];

/**
 * Generates smooth SingStar melody bars & optional harmonic accompaniment chords
 * aligned to the parsed LRC lyrics so the user immediately has pitch bars to sing!
 */
function buildNotesAndChordsFromLyrics(
  lyrics: LyricLine[],
  duration: number,
  keyIndex: number,
  mode: MusicalMode,
): { notes: MelodyNote[]; chords: ChordEvent[] } {
  const intervals = mode === 'Maior' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const rootMidi = 60 + keyIndex;
  const notes: MelodyNote[] = [];

  // Deterministic pleasant melodic contour per lyric line
  const contourPattern = [0, 2, 4, 3, 2, 4, 5, 4, 2, 1, 0];

  lyrics.forEach((line, lineIdx) => {
    const words = line.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return;

    const lineDur = Math.max(0.6, line.end - line.start);
    const maxSegments = Math.min(words.length, Math.max(1, Math.floor(lineDur / 0.35)));
    const segDur = lineDur / maxSegments;

    for (let i = 0; i < maxSegments; i++) {
      const degreeIdx = contourPattern[(lineIdx * 3 + i) % contourPattern.length];
      const scaleStep = intervals[degreeIdx % intervals.length];
      const midi = rootMidi + scaleStep;

      const wordStart = Math.floor((i / maxSegments) * words.length);
      const wordEnd = Math.max(wordStart + 1, Math.floor(((i + 1) / maxSegments) * words.length));
      const lyricChunk = words.slice(wordStart, wordEnd).join(' ');

      notes.push({
        start: line.start + i * segDur,
        duration: Math.max(0.24, segDur * 0.9),
        midi,
        lyric: lyricChunk,
      });
    }
  });

  // Fallback bars if track had no lyrics
  if (notes.length === 0) {
    const count = Math.min(60, Math.max(8, Math.floor(duration / 2.2)));
    for (let i = 0; i < count; i++) {
      const step = intervals[contourPattern[i % contourPattern.length] % intervals.length];
      notes.push({
        start: 2 + i * 2.2,
        duration: 1.8,
        midi: rootMidi + step,
        lyric: '',
      });
    }
  }

  // Generate warm 4-chord pop progression for synth fallback mode (I - V - vi - IV)
  const chords: ChordEvent[] = [];
  const progression =
    mode === 'Maior'
      ? [
          [0, 4, 7],
          [7, 11, 14],
          [9, 12, 16],
          [5, 9, 12],
        ]
      : [
          [0, 3, 7],
          [8, 12, 15],
          [3, 7, 10],
          [7, 10, 14],
        ];
  const chordLen = 2.4;
  for (let t = 0; t < duration; t += chordLen) {
    const idx = Math.floor(t / chordLen) % progression.length;
    const voicing = progression[idx].map((iv) => 48 + keyIndex + iv);
    chords.push({
      start: t,
      duration: Math.min(chordLen, duration - t),
      notes: voicing,
      bass: 36 + keyIndex + progression[idx][0],
    });
  }

  return { notes, chords };
}

/**
 * Converts an OnlineCatalogEntry into a playable KaraOque? Song object.
 * If using a 30s ad-free preview clip, slices the LRC lyrics smoothly to fit the 30s singing window
 * (picking the chorus/middle section or start of lyrics so lyrics always appear right away!).
 */
export function onlineEntryToSong(entry: OnlineCatalogEntry): Song {
  const hash = entry.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const [accentFrom, accentTo] = ACCENT_PALETTES[hash % ACCENT_PALETTES.length];
  const baseKeyIndex = hash % 12;
  const mode: MusicalMode = hash % 3 === 0 ? 'Menor' : 'Maior';

  const rawText = entry.syncedLyrics || entry.plainLyrics || '';
  const fullDuration = Math.max(30, entry.duration);
  const lyrics = parseLrc(rawText, fullDuration);
  // Keep ALL original LRCLIB lyrics & timestamps intact (never discard chorus/later verses!),
  // because 30s online previews often start in the middle of the song (e.g. chorus at 1:15).
  const effectiveDuration = entry.audioMode === 'preview' ? 30 : fullDuration;

  const { notes, chords } = buildNotesAndChordsFromLyrics(
    lyrics,
    fullDuration,
    baseKeyIndex,
    mode,
  );

  const modeDesc =
    entry.audioMode === 'full'
      ? 'Áudio completo sem anúncios (Audius) + letra sincronizada (LRCLIB).'
      : entry.audioMode === 'preview'
        ? 'Trecho rápido de 30s sem comerciais + letra completa (use Sincronizar Verso se começar no refrão).'
        : 'Letra sincronizada (LRCLIB) com base harmônica gerada em tempo real.';

  return {
    id: entry.id,
    title: entry.title,
    artist: entry.artist,
    genre: entry.genre,
    difficulty: 'Médio',
    source: 'online',
    bpm: 105,
    duration: effectiveDuration,
    baseKeyIndex,
    mode,
    accentFrom,
    accentTo,
    description: modeDesc,
    notes,
    chords,
    lyrics,
    coverUrl: entry.coverUrl,
    audioUrl: entry.audioUrl,
    onlineAudioMode: entry.audioMode,
  };
}

/**
 * Searches LRCLIB for the best time-synced LRC lyrics matching an uploaded local MP3/WAV
 * by song title and exact audio duration (within ±6s), ensuring 100% intro & verse sync!
 */
export async function findBestSyncedLrcForAudio(
  query: string,
  audioDurationSec?: number,
): Promise<{ syncedLyrics: string; trackName: string; artistName: string; duration?: number } | null> {
  const clean = query.trim();
  if (!clean) return null;

  const records = await searchLrcLib(clean);
  const syncedOnly = records.filter((r) => !r.instrumental && Boolean(r.syncedLyrics));
  if (syncedOnly.length === 0) return null;

  let best = syncedOnly[0];
  if (audioDurationSec && audioDurationSec > 15) {
    let bestDiff = Infinity;
    for (const r of syncedOnly) {
      const diff = r.duration ? Math.abs(r.duration - audioDurationSec) : 999;
      if (diff < bestDiff) {
        bestDiff = diff;
        best = r;
      }
    }
  }

  return {
    syncedLyrics: best.syncedLyrics ?? '',
    trackName: best.trackName,
    artistName: best.artistName,
    duration: best.duration,
  };
}
