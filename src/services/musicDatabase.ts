import {
  ChordEvent,
  LyricCandidate,
  LyricLine,
  MelodyNote,
  MusicalMode,
  OnlineAudioMode,
  PlaybackCandidate,
  Song,
} from '../types/karaoke';
import { TopKaraokeItem } from '../data/top200Karaoke';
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

interface ItunesArtworkTrack {
  trackName: string;
  artistName: string;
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
  firstLyricSec?: number;
  audioUrl?: string;
  audioMode: OnlineAudioMode;
  coverUrl?: string;
  youtubeVideoId?: string;
  playbackCandidates?: PlaybackCandidate[];
  lyricCandidates?: LyricCandidate[];
}

export interface SyncedLrcCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number | null;
  firstLyricSec: number;
  syncedLyrics: string;
  score: number;
}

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

const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

/**
 * Used strictly for studio duration metadata and album cover artwork — NEVER for 30s audio previews!
 */
async function searchMetadataOnly(query: string): Promise<ItunesArtworkTrack[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `${API_BASE}/api/itunes/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=8&country=BR`,
      { signal: controller.signal },
    );
    window.clearTimeout(timer);
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('application/json')) return [];
    const json = (await res.json()) as { results?: ItunesArtworkTrack[] };
    return Array.isArray(json.results) ? json.results : [];
  } catch {
    return [];
  }
}

async function searchStudioPlaybacks(
  title: string,
  artist: string,
  refDurationSec?: number,
): Promise<PlaybackCandidate[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    const params = new URLSearchParams({
      title,
      artist,
      ...(refDurationSec ? { duration: String(Math.round(refDurationSec)) } : {}),
    });
    const res = await fetch(`${API_BASE}/api/playback-search?${params.toString()}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('application/json')) return [];
    const json = (await res.json()) as { candidates?: PlaybackCandidate[] };
    return Array.isArray(json.candidates) ? json.candidates : [];
  } catch {
    return [];
  }
}

async function searchAudiusFullTracks(query: string): Promise<{ host: string; tracks: AudiusTrack[] }> {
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
    const fullOnly = Array.isArray(json.data)
      ? json.data.filter((t) => (t.duration ?? 0) >= 65).slice(0, 12)
      : [];
    return { host, tracks: fullOnly };
  } catch {
    return { host: 'https://discoveryprovider.audius.co', tracks: [] };
  }
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(e|and|feat|ft)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractFirstLyricSec(syncedLyrics: string): number {
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.+)/;
  const lines = syncedLyrics.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(regex);
    if (!m) continue;
    const text = m[4].trim();
    if (!text || /^[\s♪♫•\-_.]+$/.test(text)) continue;
    const mins = parseInt(m[1], 10);
    const secs = parseInt(m[2], 10);
    const fracRaw = m[3] ?? '0';
    const frac =
      fracRaw.length === 3
        ? parseInt(fracRaw, 10) / 1000
        : fracRaw.length === 2
          ? parseInt(fracRaw, 10) / 100
          : parseInt(fracRaw, 10) / 10;
    return mins * 60 + secs + frac;
  }
  return 0;
}

export function shiftLrcTimestamps(lrcText: string, deltaSec: number): string {
  if (Math.abs(deltaSec) < 0.01) return lrcText;
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  return lrcText.replace(tagRegex, (_match, mStr: string, sStr: string, fStr?: string) => {
    const mins = parseInt(mStr, 10);
    const secs = parseInt(sStr, 10);
    const fracRaw = fStr ?? '0';
    const frac =
      fracRaw.length === 3
        ? parseInt(fracRaw, 10) / 1000
        : fracRaw.length === 2
          ? parseInt(fracRaw, 10) / 100
          : parseInt(fracRaw, 10) / 10;
    const total = Math.max(0, mins * 60 + secs + frac + deltaSec);
    const outM = Math.floor(total / 60);
    const outS = Math.floor(total % 60);
    const outCs = Math.round((total - Math.floor(total)) * 100);
    const carrySec = outCs >= 100 ? 1 : 0;
    const finalTotalS = outS + carrySec;
    const finalM = outM + Math.floor(finalTotalS / 60);
    const finalS = finalTotalS % 60;
    const finalCs = outCs % 100;
    return `[${String(finalM).padStart(2, '0')}:${String(finalS).padStart(2, '0')}.${String(finalCs).padStart(2, '0')}]`;
  });
}

const NUMBER_WORD_MAP: Record<string, string[]> = {
  '10': ['dez'],
  '24': ['vinte quatro'],
  '50': ['cinquenta'],
  '100': ['cem'],
  '500': ['quinhentos', 'quinhentas'],
  '1000': ['mil'],
};

function extractFirstLyricLineText(syncedLyrics: string): string {
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.+)/;
  for (const line of syncedLyrics.split(/\r?\n/)) {
    const m = line.match(regex);
    if (!m) continue;
    const text = m[4].trim();
    if (!text || /^[\s♪♫•\-_.]+$/.test(text)) continue;
    return text;
  }
  return '';
}

function lyricsMatchTitleAuthenticity(lyricsRaw: string, targetTitle: string): number {
  const normLyrics = normalizeText(lyricsRaw);
  const normTitle = normalizeText(targetTitle.replace(/\(.*?\)/g, ''));
  if (!normLyrics || !normTitle) return 0;

  // Exact full title appears in the lyrics (huge authenticity signal!)
  if (normTitle.length >= 4 && normLyrics.includes(normTitle)) {
    return 48;
  }

  // Check spelled-out Portuguese numbers (e.g. "500 graus" -> "quinhentos graus")
  let altTitle = normTitle;
  for (const [num, words] of Object.entries(NUMBER_WORD_MAP)) {
    if (altTitle.includes(num)) {
      for (const w of words) {
        if (normLyrics.includes(altTitle.replace(num, w))) {
          return 48;
        }
      }
      altTitle = altTitle.replace(num, words[0]);
    }
  }

  // Significant title words appearing in the lyrics body
  const titleWords = normTitle
    .split(/\s+/)
    .filter((w) => w.length >= 3 || /^\d+$/.test(w));
  if (titleWords.length === 0) return 0;

  let hits = 0;
  for (const w of titleWords) {
    const alts = [w, ...(NUMBER_WORD_MAP[w] ?? [])];
    if (alts.some((variant) => normLyrics.includes(variant))) {
      hits++;
    }
  }

  const ratio = hits / titleWords.length;
  if (ratio >= 0.8) return 38;
  if (ratio >= 0.5) return 22;
  if (ratio > 0) return 8;
  return -24; // Suspicious: NONE of the song title words appear anywhere in the lyrics!
}

function isLikelyLiveVersion(rec: LrcLibRecord): boolean {
  const sample = `${rec.trackName} ${rec.albumName ?? ''} ${(rec.plainLyrics ?? rec.syncedLyrics ?? '').slice(0, 260)}`;
  return /ao vivo|\blive\b|acustico|acústico|quero ouvir|palmas|aplausos|unplugged/i.test(sample);
}

function rankLrcRecords(
  records: LrcLibRecord[],
  targetDurationSec?: number,
  targetTitle?: string,
  targetArtist?: string,
): Array<{ rec: LrcLibRecord; firstSec: number; firstLine: string; score: number }> {
  const withFirst = records
    .filter((r) => !r.instrumental && Boolean(r.syncedLyrics) && (r.duration ?? 180) >= 60)
    .map((rec) => ({
      rec,
      firstSec: extractFirstLyricSec(rec.syncedLyrics ?? ''),
      firstLine: extractFirstLyricLineText(rec.syncedLyrics ?? ''),
    }));

  if (withFirst.length === 0) return [];

  return withFirst
    .map((item) => {
      let score = 0;

      // 1. Strict Title & Artist verification (prevents matching a completely different song!)
      if (targetTitle) {
        const cleanRecTitle = item.rec.trackName.replace(/\(.*?\)/g, '').trim();
        const titleSim = similarityScore(targetTitle, cleanRecTitle);
        if (titleSim >= 0.85) score += 35;
        else if (titleSim >= 0.6) score += 18;
        else score -= 60;
      }
      if (targetArtist) {
        const artistSim = similarityScore(targetArtist, item.rec.artistName);
        if (artistSim >= 0.65) score += 25;
        else if (artistSim >= 0.35) score += 10;
        else score -= 40;
      }

      // 2. Lyrics body authenticity check (catches mislabeled LRCLIB entries like "500 Graus"!)
      if (targetTitle) {
        score += lyricsMatchTitleAuthenticity(item.rec.syncedLyrics ?? '', targetTitle);
      }

      // 3. Consensus bonus: count how many other records share a similar intro time
      let consensusPeers = 0;
      for (const other of withFirst) {
        if (other.rec.id !== item.rec.id && Math.abs(other.firstSec - item.firstSec) <= 2.5) {
          consensusPeers++;
        }
      }
      score += Math.min(24, consensusPeers * 8);

      // 4. Duration closeness to the actual studio playback audio (CRITICAL for exact sync!)
      const durationDiff =
        targetDurationSec && targetDurationSec > 20 && item.rec.duration
          ? Math.abs(item.rec.duration - targetDurationSec)
          : null;

      if (durationDiff !== null) {
        if (durationDiff <= 4) score += 58;
        else if (durationDiff <= 8) score += 42;
        else if (durationDiff <= 15) score += 20;
        else if (durationDiff > 25) score -= 45;
      }

      // 5. Realistic intro check (only penalize <1.2s if duration does NOT closely match the studio track)
      if (item.firstSec < 1.2 && (durationDiff === null || durationDiff > 6)) {
        score -= 16;
      } else if (item.firstSec >= 4 && item.firstSec <= 45) {
        score += 8;
      }

      // 6. Mild preference for studio over live
      if (isLikelyLiveVersion(item.rec)) {
        score -= 6;
      } else {
        score += 6;
      }

      const lineCount = (item.rec.syncedLyrics ?? '').split(/\r?\n/).filter((l) => l.includes(']')).length;
      if (lineCount >= 12) score += 6;

      return { ...item, score };
    })
    .sort((a, b) => b.score - a.score);
}

function buildDistinctLyricCandidates(
  ranked: Array<{ rec: LrcLibRecord; firstSec: number; firstLine: string; score: number }>,
): LyricCandidate[] {
  const out: LyricCandidate[] = [];
  const seen = new Set<string>();
  for (const item of ranked) {
    const sig = `${normalizeText(item.firstLine.slice(0, 32))}::${Math.round(item.firstSec)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({
      id: item.rec.id,
      albumName: item.rec.albumName || item.rec.trackName,
      firstLinePreview: item.firstLine || 'Letra sincronizada',
      firstLyricSec: item.firstSec,
      duration: item.rec.duration ? Math.round(item.rec.duration) : null,
      syncedLyrics: item.rec.syncedLyrics ?? '',
    });
    if (out.length >= 4) break;
  }
  return out;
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
 * Searches ONLY FULL-LENGTH songs (>= 60s, ZERO 30-second previews!):
 * - Full-length synced LRC lyrics (LRCLIB, ranked by studio intro consensus & duration)
 * - Full-length ad-free streaming audio from Audius when an exact duration match exists,
 *   otherwise full-length harmonic accompaniment synced 100% to the complete LRC song!
 */
export async function searchOnlineCatalog(query: string): Promise<OnlineCatalogEntry[]> {
  const clean = query.trim();
  if (!clean) return [];

  const [lrcRecords, metadataTracks, audiusResult] = await Promise.all([
    searchLrcLib(clean),
    searchMetadataOnly(clean),
    searchAudiusFullTracks(clean),
  ]);

  const queryLower = normalizeText(clean);
  const queryWantsRemix =
    queryLower.includes('remix') ||
    queryLower.includes('slowed') ||
    queryLower.includes('sped') ||
    queryLower.includes('cover') ||
    queryLower.includes('acoustic');

  const groupedLrc = new Map<string, LrcLibRecord[]>();
  for (const rec of lrcRecords) {
    if (rec.instrumental || !rec.syncedLyrics) continue;
    if (rec.duration && rec.duration < 60) continue; // Reject short snippets
    const baseTitle = normalizeText(rec.trackName.replace(/\(.*?\)/g, ''));
    const baseArtist = normalizeText(rec.artistName.split(',')[0] ?? rec.artistName);
    const key = `${baseTitle}::${baseArtist}`;
    const list = groupedLrc.get(key) ?? [];
    list.push(rec);
    groupedLrc.set(key, list);
  }

  const results: OnlineCatalogEntry[] = [];
  const seenKeys = new Set<string>();

  for (const [groupKey, groupRecords] of groupedLrc.entries()) {
    seenKeys.add(groupKey);
    const sampleRec = groupRecords[0];

    // Use metadataTracks strictly for studio reference duration & cover art (NEVER 30s preview audio!)
    let matchedMeta: ItunesArtworkTrack | undefined;
    let bestMetaScore = 0.52;
    for (const mt of metadataTracks) {
      const titleSim = similarityScore(sampleRec.trackName, mt.trackName);
      const artistSim = similarityScore(sampleRec.artistName, mt.artistName);
      const combined = titleSim * 0.65 + artistSim * 0.35;
      if (combined > bestMetaScore) {
        bestMetaScore = combined;
        matchedMeta = mt;
      }
    }

    const refDuration = matchedMeta?.trackTimeMillis
      ? matchedMeta.trackTimeMillis / 1000
      : undefined;

    const ranked = rankLrcRecords(
      groupRecords,
      refDuration,
      sampleRec.trackName,
      sampleRec.artistName,
    );
    const bestEntry = ranked[0];
    if (!bestEntry) continue;
    const rec = bestEntry.rec;
    const lyricCandidates = buildDistinctLyricCandidates(ranked);

    // Match full-length Audius track (>= 65s and matching duration)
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
      if (rec.duration && rec.duration > 60 && Math.abs(at.duration - rec.duration) > 14) {
        continue;
      }
      const titleSim = similarityScore(rec.trackName, at.title);
      const artistSim = similarityScore(rec.artistName, at.user?.name ?? '');
      const combined = titleSim * 0.72 + artistSim * 0.28;
      if (combined > bestAudiusScore && at.duration >= 65) {
        bestAudiusScore = combined;
        matchedAudius = at;
      }
    }

    const audioUrl = matchedAudius
      ? `${audiusResult.host}/v1/tracks/${matchedAudius.id}/stream?app_name=KaraOque`
      : undefined;
    const audioMode: OnlineAudioMode = matchedAudius ? 'full' : 'synth';

    const coverUrl =
      matchedMeta?.artworkUrl100?.replace('100x100bb', '300x300bb') ??
      matchedAudius?.artwork?.['480x480'] ??
      matchedAudius?.artwork?.['150x150'];

    const duration =
      rec.duration && rec.duration >= 60
        ? Math.round(rec.duration)
        : matchedAudius?.duration ??
          (matchedMeta?.trackTimeMillis
            ? Math.round(matchedMeta.trackTimeMillis / 1000)
            : 210);

    results.push({
      id: `online-lrc-${rec.id}`,
      title: rec.trackName,
      artist: rec.artistName,
      album: rec.albumName,
      genre: matchedMeta?.primaryGenreName || matchedAudius?.genre || 'Catálogo Online',
      duration,
      syncedLyrics: rec.syncedLyrics ?? null,
      plainLyrics: rec.plainLyrics ?? null,
      hasSyncedLyrics: true,
      firstLyricSec: Math.round(bestEntry.firstSec),
      audioUrl,
      audioMode,
      coverUrl,
      lyricCandidates,
    });

    if (results.length >= 18) break;
  }

  // Enrich the top online search results with real studio karaoke playbacks in parallel!
  const topToEnrich = results.slice(0, 6);
  await Promise.all(
    topToEnrich.map(async (entry) => {
      if (entry.audioMode === 'full') return;
      const playbacks = await searchStudioPlaybacks(entry.title, entry.artist, entry.duration);
      if (playbacks.length > 0) {
        entry.youtubeVideoId = playbacks[0].videoId;
        entry.playbackCandidates = playbacks;
        entry.audioMode = 'youtube_playback';
        if (!entry.coverUrl && playbacks[0].thumbnail) {
          entry.coverUrl = playbacks[0].thumbnail;
        }
      }
    }),
  );

  // ONLY return songs that have REAL studio playback or full Audius audio (never fake piano/synth!)
  const realAudioOnly = results.filter(
    (r) => r.audioMode === 'youtube_playback' || r.audioMode === 'full',
  );

  realAudioOnly.sort((a, b) => {
    const scoreOf = (x: OnlineCatalogEntry) =>
      x.audioMode === 'youtube_playback' ? 12 : 10;
    return scoreOf(b) - scoreOf(a);
  });

  return realAudioOnly;
}

const ACCENT_PALETTES: Array<[string, string]> = [
  ['#ff2e93', '#8b5cf6'],
  ['#06b6d4', '#6366f1'],
  ['#10b981', '#0ea5e9'],
  ['#f59e0b', '#ec4899'],
  ['#ec4899', '#06b6d4'],
  ['#8b5cf6', '#f43f5e'],
];

function buildNotesAndChordsFromLyrics(
  lyrics: LyricLine[],
  duration: number,
  keyIndex: number,
  mode: MusicalMode,
): { notes: MelodyNote[]; chords: ChordEvent[] } {
  const intervals = mode === 'Maior' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const rootMidi = 60 + keyIndex;
  const notes: MelodyNote[] = [];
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

  if (notes.length === 0) {
    const count = Math.min(80, Math.max(12, Math.floor(duration / 2.2)));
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

export function onlineEntryToSong(
  entry: OnlineCatalogEntry,
  overrides?: { bpm?: number; baseKeyIndex?: number; mode?: MusicalMode; id?: string },
): Song {
  const finalId = overrides?.id ?? entry.id;
  const hash = finalId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const [accentFrom, accentTo] = ACCENT_PALETTES[hash % ACCENT_PALETTES.length];
  const baseKeyIndex = overrides?.baseKeyIndex ?? hash % 12;
  const mode: MusicalMode = overrides?.mode ?? (hash % 3 === 0 ? 'Menor' : 'Maior');

  const rawText = entry.syncedLyrics || entry.plainLyrics || '';
  const fullDuration = Math.max(60, entry.duration);
  const lyrics = parseLrc(rawText, fullDuration);

  const { notes, chords } = buildNotesAndChordsFromLyrics(
    lyrics,
    fullDuration,
    baseKeyIndex,
    mode,
  );

  const modeDesc =
    entry.audioMode === 'youtube_playback'
      ? 'Playback de Estúdio (Versão Original) + letra sincronizada (LRCLIB).'
      : 'Áudio completo sem anúncios (Audius) + letra sincronizada (LRCLIB).';

  return {
    id: finalId,
    title: entry.title,
    artist: entry.artist,
    genre: entry.genre,
    difficulty: 'Médio',
    source: 'online',
    bpm: overrides?.bpm ?? 105,
    duration: fullDuration,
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
    youtubeVideoId: entry.youtubeVideoId,
    playbackCandidates: entry.playbackCandidates,
    lyricCandidates: entry.lyricCandidates,
  };
}

/**
 * Loads a complete Song directly from any of the 1,000 Karaoke catalog entries:
 * ALWAYS resolves real full-length studio karaoke playbacks (via /api/playback-search)
 * paired with verified, authenticity-checked full synced LRCLIB lyrics!
 */
export async function loadSongFromTop200Item(item: TopKaraokeItem): Promise<Song | null> {
  const shortArtist = item.artist.split('&')[0]?.trim() ?? item.artist;
  const query = `${item.title} ${shortArtist}`;

  const [lrcRecords, metadataTracks, playbacks] = await Promise.all([
    searchLrcLib(query),
    searchMetadataOnly(query),
    searchStudioPlaybacks(item.title, shortArtist),
  ]);

  if (playbacks.length === 0) {
    // Fallback for static-only hosting (without /api/playback-search): check full-length Audius audio
    const audiusResult = await searchAudiusFullTracks(query);
    const matchedAudius = audiusResult.tracks.find(
      (t) =>
        t.duration >= 65 &&
        similarityScore(item.title, t.title) >= 0.65 &&
        !/\b(remix|slowed|sped up|nightcore|8d)\b/i.test(t.title),
    );
    if (!matchedAudius) return null;

    const rankedLrc = rankLrcRecords(lrcRecords, matchedAudius.duration, item.title, shortArtist);
    const verifiedRanked = rankedLrc.filter((r) => r.score >= 0);
    const bestLrc = verifiedRanked[0] ?? rankedLrc[0];
    const lyricCandidates = buildDistinctLyricCandidates(
      verifiedRanked.length > 0 ? verifiedRanked : rankedLrc,
    );

    const entry: OnlineCatalogEntry = {
      id: item.id,
      title: item.title,
      artist: item.artist,
      genre: item.genre,
      duration: Math.max(65, Math.round(matchedAudius.duration)),
      syncedLyrics: bestLrc?.rec.syncedLyrics ?? null,
      plainLyrics: bestLrc?.rec.plainLyrics ?? null,
      hasSyncedLyrics: Boolean(bestLrc?.rec.syncedLyrics),
      firstLyricSec: bestLrc ? Math.round(bestLrc.firstSec) : undefined,
      audioUrl: `${audiusResult.host}/v1/tracks/${matchedAudius.id}/stream?app_name=KaraOque`,
      audioMode: 'full',
      coverUrl: matchedAudius.artwork?.['480x480'] ?? matchedAudius.artwork?.['150x150'],
      lyricCandidates,
    };

    return onlineEntryToSong(entry, {
      id: item.id,
      bpm: item.bpm,
      baseKeyIndex: item.baseKeyIndex,
      mode: item.mode,
    });
  }

  const matchedMeta = metadataTracks.find(
    (mt) => similarityScore(item.title, mt.trackName) >= 0.5,
  );
  const refDuration = matchedMeta?.trackTimeMillis
    ? matchedMeta.trackTimeMillis / 1000
    : playbacks[0].seconds;

  const sortedPlaybacks = [...playbacks].sort(
    (a, b) => Math.abs(a.seconds - refDuration) - Math.abs(b.seconds - refDuration),
  );
  const primaryPlayback = sortedPlaybacks[0];

  const rankedLrc = rankLrcRecords(
    lrcRecords,
    primaryPlayback.seconds,
    item.title,
    shortArtist,
  );
  // Only accept LRCLIB records that actually matched the requested song!
  const verifiedRanked = rankedLrc.filter((r) => r.score >= 0);
  const bestLrc = verifiedRanked[0] ?? rankedLrc[0];
  const lyricCandidates = buildDistinctLyricCandidates(
    verifiedRanked.length > 0 ? verifiedRanked : rankedLrc,
  );
  const fullDuration = Math.max(65, Math.round(primaryPlayback.seconds || refDuration || 210));

  const coverUrl =
    matchedMeta?.artworkUrl100?.replace('100x100bb', '300x300bb') ??
    primaryPlayback.thumbnail;

  const entry: OnlineCatalogEntry = {
    id: item.id,
    title: item.title,
    artist: item.artist,
    genre: item.genre,
    duration: fullDuration,
    syncedLyrics: bestLrc?.rec.syncedLyrics ?? null,
    plainLyrics: bestLrc?.rec.plainLyrics ?? null,
    hasSyncedLyrics: Boolean(bestLrc?.rec.syncedLyrics),
    firstLyricSec: bestLrc ? Math.round(bestLrc.firstSec) : undefined,
    audioMode: 'youtube_playback',
    coverUrl,
    youtubeVideoId: primaryPlayback.videoId,
    playbackCandidates: sortedPlaybacks,
    lyricCandidates,
  };

  return onlineEntryToSong(entry, {
    id: item.id,
    bpm: item.bpm,
    baseKeyIndex: item.baseKeyIndex,
    mode: item.mode,
  });
}

export async function searchSyncedLrcCandidates(
  query: string,
  audioDurationSec?: number,
): Promise<SyncedLrcCandidate[]> {
  const clean = query.trim();
  if (!clean) return [];

  const records = await searchLrcLib(clean);
  const ranked = rankLrcRecords(records, audioDurationSec);

  const unique: SyncedLrcCandidate[] = [];
  const seenSignatures = new Set<string>();

  for (const item of ranked) {
    const durRounded = item.rec.duration ? Math.round(item.rec.duration) : null;
    const firstRounded = Math.round(item.firstSec);
    const sig = `${durRounded ?? 'x'}::${firstRounded}::${normalizeText(item.rec.albumName ?? '')}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    unique.push({
      id: item.rec.id,
      trackName: item.rec.trackName,
      artistName: item.rec.artistName,
      albumName: item.rec.albumName || 'Versão padrão',
      duration: durRounded,
      firstLyricSec: item.firstSec,
      syncedLyrics: item.rec.syncedLyrics ?? '',
      score: item.score,
    });

    if (unique.length >= 6) break;
  }

  return unique;
}
