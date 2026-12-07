import {
  ChordEvent,
  LyricCandidate,
  LyricLine,
  MelodyNote,
  MusicalMode,
  OnlineAudioMode,
  PlaybackCandidate,
  Song,
  SyncConfidence,
} from '../types/karaoke';
import { TopKaraokeItem } from '../data/top200Karaoke';
import {
  buildOverridePlaybackCandidate,
  findSongSyncOverride,
  SongSyncOverride,
} from '../data/songSyncOverrides';
import {
  analyzeLrcQuality,
  isNonSingableLyricText,
  LrcQualityReport,
  parseLrc,
} from '../utils/lrcParser';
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
  selectedLrcId?: number;
  lrcAlbumName?: string;
  lrcDurationSec?: number;
  syncConfidence?: SyncConfidence;
  syncDurationDiffSec?: number;
  syncOverrideApplied?: boolean;
  syncOverrideNote?: string;
  defaultLyricDelaySec?: number;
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
  isLive?: boolean;
  outOfOrderCount?: number;
}

interface RankedLrcItem {
  rec: LrcLibRecord;
  firstSec: number;
  firstLine: string;
  score: number;
  isLive: boolean;
  quality: LrcQualityReport;
}

const LRCLIB_HEADERS = {
  'Lrclib-Client': 'KaraOque v2.0 (https://karaoque-xi.vercel.app)',
};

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
        headers: LRCLIB_HEADERS,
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

async function searchLrcLibStructured(
  title: string,
  artist: string,
): Promise<LrcLibRecord[]> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5500);
    const params = new URLSearchParams({ track_name: title.trim() });
    if (artist.trim()) params.set('artist_name', artist.trim());
    const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      headers: LRCLIB_HEADERS,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return [];
    const data = (await res.json()) as LrcLibRecord[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function fetchLrcLibExact(
  title: string,
  artist: string,
  durationSec?: number,
): Promise<LrcLibRecord | null> {
  if (!title.trim() || !artist.trim()) return null;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const params = new URLSearchParams({
      track_name: title.trim(),
      artist_name: artist.trim(),
    });
    if (durationSec && durationSec >= 60) {
      params.set('duration', String(Math.round(durationSec)));
    }
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: LRCLIB_HEADERS,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as LrcLibRecord;
    return data && typeof data.id === 'number' ? data : null;
  } catch {
    return null;
  }
}

async function fetchLrcLibById(id: number): Promise<LrcLibRecord | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://lrclib.net/api/get/${id}`, {
      headers: LRCLIB_HEADERS,
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as LrcLibRecord;
    return data && typeof data.id === 'number' ? data : null;
  } catch {
    return null;
  }
}

function dedupeLrcRecords(lists: Array<LrcLibRecord | LrcLibRecord[] | null>): LrcLibRecord[] {
  const byId = new Map<number, LrcLibRecord>();
  for (const item of lists) {
    if (!item) continue;
    const arr = Array.isArray(item) ? item : [item];
    for (const rec of arr) {
      if (rec && typeof rec.id === 'number' && !byId.has(rec.id)) {
        byId.set(rec.id, rec);
      }
    }
  }
  return [...byId.values()];
}

async function searchLrcLibEnhanced(
  title: string,
  artist: string,
  refDurationSec?: number,
  preferredLrcId?: number,
): Promise<LrcLibRecord[]> {
  const cleanTitle = title.replace(/\(.*?\)/g, '').trim() || title.trim();
  const shortArtist = (artist.split('&')[0] ?? artist).split(',')[0]?.trim() ?? '';

  const [structured, broad, exact, pinned] = await Promise.all([
    searchLrcLibStructured(cleanTitle, shortArtist),
    searchLrcLib(`${cleanTitle} ${shortArtist}`.trim()),
    refDurationSec ? fetchLrcLibExact(cleanTitle, shortArtist, refDurationSec) : Promise.resolve(null),
    preferredLrcId ? fetchLrcLibById(preferredLrcId) : Promise.resolve(null),
  ]);

  return dedupeLrcRecords([pinned, exact, structured, broad]);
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
      `${API_BASE}/api/itunes/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=10&country=BR`,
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
    const timer = window.setTimeout(() => controller.abort(), 7500);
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
  const lines = parseLrc(syncedLyrics, 300, { allowPlainFallback: false });
  return lines[0]?.start ?? 0;
}

export function shiftLrcTimestamps(lrcText: string, deltaSec: number): string {
  if (Math.abs(deltaSec) < 0.01) return lrcText;
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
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
  const lines = parseLrc(syncedLyrics, 300, { allowPlainFallback: false });
  for (const l of lines) {
    if (!isNonSingableLyricText(l.text)) return l.text;
  }
  return '';
}

function lyricsMatchTitleAuthenticity(lyricsRaw: string, targetTitle: string): number {
  const normLyrics = normalizeText(lyricsRaw);
  const normTitle = normalizeText(targetTitle.replace(/\(.*?\)/g, ''));
  if (!normLyrics || !normTitle) return 0;

  if (normTitle.length >= 4 && normLyrics.includes(normTitle)) {
    return 46;
  }

  let altTitle = normTitle;
  for (const [num, words] of Object.entries(NUMBER_WORD_MAP)) {
    if (altTitle.includes(num)) {
      for (const w of words) {
        if (normLyrics.includes(altTitle.replace(num, w))) {
          return 46;
        }
      }
      altTitle = altTitle.replace(num, words[0]);
    }
  }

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
  if (ratio >= 0.8) return 36;
  if (ratio >= 0.5) return 20;
  if (ratio > 0) return 6;
  return -26;
}

const LIVE_TEXT_REGEX =
  /ao vivo|\blive\b|acustico|acústico|unplugged|\bdvd\b|mtv|quero ouvir|palmas|aplausos|turn[eê]|\btour\b|pocket show/i;

function isLikelyLiveVersion(rec: LrcLibRecord): boolean {
  const sample = `${rec.trackName} ${rec.albumName ?? ''} ${(rec.plainLyrics ?? rec.syncedLyrics ?? '').slice(0, 320)}`;
  return LIVE_TEXT_REGEX.test(sample);
}

function isLikelyLivePlayback(pb: PlaybackCandidate): boolean {
  if (typeof pb.isLive === 'boolean') return pb.isLive;
  return LIVE_TEXT_REGEX.test(`${pb.title} ${pb.author}`);
}

function rankLrcRecords(
  records: LrcLibRecord[],
  targetDurationSec?: number,
  targetTitle?: string,
  targetArtist?: string,
  preferredLrcId?: number,
): RankedLrcItem[] {
  const withQuality = records
    .filter((r) => !r.instrumental && Boolean(r.syncedLyrics) && (r.duration ?? 180) >= 60)
    .map((rec) => {
      const quality = analyzeLrcQuality(rec.syncedLyrics ?? '', targetDurationSec ?? rec.duration);
      const selfQuality =
        rec.duration && rec.duration >= 60 && rec.duration !== (targetDurationSec ?? rec.duration)
          ? analyzeLrcQuality(rec.syncedLyrics ?? '', rec.duration)
          : quality;
      const selfInconsistent =
        rec.duration && rec.duration >= 60 && rec.duration - quality.lastSec > 75 && quality.lastSec / rec.duration < 0.78;
      const effectiveQuality = selfInconsistent
        ? { ...quality, score: Math.min(quality.score, selfQuality.score) - 35, isReliable: false }
        : quality;
      return {
        rec,
        quality: effectiveQuality,
        firstSec: effectiveQuality.firstSec,
        firstLine: extractFirstLyricLineText(rec.syncedLyrics ?? ''),
        isLive: isLikelyLiveVersion(rec),
      };
    })
    .filter((item) => item.quality.lineCount >= 4);

  if (withQuality.length === 0) return [];

  const targetWantsLive = targetTitle ? LIVE_TEXT_REGEX.test(targetTitle) : false;

  return withQuality
    .map((item) => {
      let score = 0;

      // 0. Manual curated override pin
      if (preferredLrcId && item.rec.id === preferredLrcId) {
        score += 500;
      }

      // 1. Strict Title & Artist verification (prevents matching a completely different song!)
      if (targetTitle) {
        const cleanRecTitle = item.rec.trackName.replace(/\(.*?\)/g, '').trim();
        const titleSim = similarityScore(targetTitle, cleanRecTitle);
        if (titleSim >= 0.88) score += 38;
        else if (titleSim >= 0.65) score += 20;
        else if (titleSim >= 0.45) score -= 12;
        else score -= 75;
      }
      if (targetArtist) {
        const artistSim = similarityScore(targetArtist, item.rec.artistName);
        if (artistSim >= 0.65) score += 28;
        else if (artistSim >= 0.35) score += 12;
        else score -= 45;
      }

      // 2. Lyrics body authenticity check (catches mislabeled LRCLIB entries)
      if (targetTitle) {
        score += lyricsMatchTitleAuthenticity(item.rec.syncedLyrics ?? '', targetTitle);
      }

      // 3. LRC chronological order, density & timeline coverage quality!
      score += item.quality.score;

      // 4. Consensus bonus among reliable peers with same live/studio type
      let consensusPeers = 0;
      for (const other of withQuality) {
        if (
          other.rec.id !== item.rec.id &&
          other.isLive === item.isLive &&
          other.quality.isReliable &&
          Math.abs(other.firstSec - item.firstSec) <= 2.5
        ) {
          consensusPeers++;
        }
      }
      score += Math.min(20, consensusPeers * 7);

      // 5. Duration closeness to the target audio
      const durationDiff =
        targetDurationSec && targetDurationSec > 20 && item.rec.duration
          ? Math.abs(item.rec.duration - targetDurationSec)
          : null;

      if (durationDiff !== null) {
        if (durationDiff <= 2) score += 62;
        else if (durationDiff <= 5) score += 46;
        else if (durationDiff <= 9) score += 26;
        else if (durationDiff <= 15) score += 8;
        else if (durationDiff <= 25) score -= 24;
        else score -= 58;
      }

      // 6. Realistic intro check
      if (item.firstSec < 1.2 && (durationDiff === null || durationDiff > 5)) {
        score -= 14;
      } else if (item.firstSec >= 3 && item.firstSec <= 48) {
        score += 8;
      }

      // 7. Studio vs Live preference (respecting target title)
      if (!targetWantsLive) {
        score += item.isLive ? -22 : 12;
      } else {
        score += item.isLive ? 14 : -12;
      }

      return { ...item, score };
    })
    .sort((a, b) => b.score - a.score);
}

function buildDistinctLyricCandidates(ranked: RankedLrcItem[]): LyricCandidate[] {
  const out: LyricCandidate[] = [];
  const seen = new Set<string>();
  for (const item of ranked) {
    // Do not include clearly corrupted or wrong-song LRCs as selectable candidates
    if (item.score < -15 && out.length > 0) continue;
    const sig = `${item.rec.id}::${Math.round(item.firstSec)}::${item.rec.duration ? Math.round(item.rec.duration) : 'x'}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({
      id: item.rec.id,
      albumName: item.rec.albumName || item.rec.trackName,
      firstLinePreview: item.firstLine || 'Letra sincronizada',
      firstLyricSec: item.firstSec,
      duration: item.rec.duration ? Math.round(item.rec.duration) : null,
      syncedLyrics: item.rec.syncedLyrics ?? '',
      isLive: item.isLive,
      qualityScore: item.score,
      outOfOrderCount: item.quality.outOfOrderCount,
    });
    if (out.length >= 6) break;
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

function scorePlaybackLyricPair(
  pb: PlaybackCandidate,
  lrc: RankedLrcItem,
  targetWantsLive: boolean,
  onlyLiveOfficialRelease = false,
): { pairScore: number; durDiff: number | null; liveMismatch: boolean } {
  const pbIsLive = isLikelyLivePlayback(pb);
  const rawLiveMismatch = pbIsLive !== lrc.isLive;
  const liveMismatch = rawLiveMismatch && !(onlyLiveOfficialRelease && lrc.isLive && !pbIsLive);
  const durDiff =
    lrc.rec.duration && lrc.rec.duration >= 60
      ? Math.abs(pb.seconds - lrc.rec.duration)
      : null;

  let pairScore = (pb.score ?? 0) * 0.85 + lrc.score;

  // Tight duration matching is the #1 guarantee of studio-master alignment
  if (durDiff !== null) {
    if (durDiff <= 2) pairScore += 76;
    else if (durDiff <= 4) pairScore += 56;
    else if (durDiff <= 7) pairScore += 34;
    else if (durDiff <= 12) pairScore += 12;
    else if (durDiff <= 20) pairScore -= 22;
    else if (durDiff <= 35) pairScore -= 56;
    else pairScore -= 90;
  }

  // Live vs Studio parity prevents out-of-order choruses/spoken interludes!
  if (liveMismatch) {
    pairScore -= 78;
  } else if (!pbIsLive && !lrc.isLive) {
    pairScore += targetWantsLive ? 4 : 28;
  } else if (pbIsLive && lrc.isLive) {
    pairScore += durDiff !== null && durDiff <= 5 ? 14 : -8;
  }

  // Strongly prefer reliable, monotonic, full-coverage LRC
  if (lrc.quality.isReliable) pairScore += 22;
  else pairScore -= 42;

  if (lrc.quality.outOfOrderCount >= 2) {
    pairScore -= 55;
  }

  // Official studio playback with tight duration match gets extra reliability boost
  if (pb.isOfficial && durDiff !== null && durDiff <= 5 && !liveMismatch) {
    pairScore += 32;
  }

  return { pairScore, durDiff, liveMismatch };
}

function computeSyncConfidence(
  override: SongSyncOverride | null,
  lrc: RankedLrcItem | undefined,
  durDiff: number | null,
  liveMismatch: boolean,
): SyncConfidence {
  if (override?.verified) return 'verified';
  if (!lrc) return 'low';
  if (
    lrc.quality.isReliable &&
    lrc.quality.outOfOrderCount === 0 &&
    !liveMismatch &&
    durDiff !== null &&
    durDiff <= 4
  ) {
    return 'high';
  }
  if (
    lrc.quality.isReliable &&
    !liveMismatch &&
    (durDiff === null || durDiff <= 10)
  ) {
    return 'medium';
  }
  return 'low';
}

interface JointPairResult {
  primaryPlayback: PlaybackCandidate;
  orderedPlaybacks: PlaybackCandidate[];
  bestLrc: RankedLrcItem | undefined;
  lyricCandidates: LyricCandidate[];
  syncConfidence: SyncConfidence;
  syncDurationDiffSec: number | undefined;
}

function selectBestPlaybackAndLyricPair(
  playbacks: PlaybackCandidate[],
  lrcRecords: LrcLibRecord[],
  targetTitle: string,
  targetArtist: string,
  studioRefDuration?: number,
  override?: SongSyncOverride | null,
): JointPairResult {
  const targetWantsLive = LIVE_TEXT_REGEX.test(targetTitle);

  // Rank LRCs once against studio reference duration to filter junk early
  const baseRankedLrc = rankLrcRecords(
    lrcRecords,
    studioRefDuration,
    targetTitle,
    targetArtist,
    override?.preferredLrcId,
  );
  const viableLrcs = baseRankedLrc.filter((r) => r.score >= -15).slice(0, 10);
  const lrcPool = viableLrcs.length > 0 ? viableLrcs : baseRankedLrc.slice(0, 5);

  // Prepend override playback if specified
  let playbackPool = [...playbacks];
  if (override?.youtubeVideoId) {
    const existing = playbackPool.find((p) => p.videoId === override.youtubeVideoId);
    const pinned =
      existing ??
      buildOverridePlaybackCandidate(
        override,
        targetTitle,
        targetArtist,
        studioRefDuration ?? playbacks[0]?.seconds ?? 210,
      );
    if (pinned) {
      playbackPool = [
        { ...pinned, score: Math.max(999, pinned.score ?? 999) },
        ...playbackPool.filter((p) => p.videoId !== pinned.videoId),
      ];
    }
  }

  // If no viable LRC exists, keep playbacks ordered by their studio playback score
  if (lrcPool.length === 0) {
    const ordered = [...playbackPool].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return {
      primaryPlayback: ordered[0],
      orderedPlaybacks: ordered,
      bestLrc: undefined,
      lyricCandidates: [],
      syncConfidence: override?.verified ? 'verified' : 'low',
      syncDurationDiffSec: undefined,
    };
  }

  // Score every (playback, lrc) pair together!
  let bestPair: {
    pb: PlaybackCandidate;
    lrc: RankedLrcItem;
    pairScore: number;
    durDiff: number | null;
    liveMismatch: boolean;
  } | null = null;

  const bestScorePerPlayback = new Map<string, number>();

  const reliableLrcs = lrcPool.filter((l) => l.quality.isReliable);
  const onlyLiveOfficialRelease =
    reliableLrcs.length > 0 && reliableLrcs.every((l) => l.isLive);

  for (const pb of playbackPool) {
    let pbBest = -Infinity;
    for (const lrc of lrcPool) {
      const evaluated = scorePlaybackLyricPair(pb, lrc, targetWantsLive, onlyLiveOfficialRelease);
      if (evaluated.pairScore > pbBest) {
        pbBest = evaluated.pairScore;
      }
      if (!bestPair || evaluated.pairScore > bestPair.pairScore) {
        bestPair = { pb, lrc, ...evaluated };
      }
    }
    bestScorePerPlayback.set(pb.videoId, pbBest);
  }

  const orderedPlaybacks = [...playbackPool].sort(
    (a, b) =>
      (bestScorePerPlayback.get(b.videoId) ?? b.score ?? 0) -
      (bestScorePerPlayback.get(a.videoId) ?? a.score ?? 0),
  );

  const winnerPb = bestPair?.pb ?? orderedPlaybacks[0];
  const winnerLrc = bestPair?.lrc;

  // Build lyric candidates ordered by how well they match the winning playback
  const lrcsForWinner = [...lrcPool].sort(
    (a, b) =>
      scorePlaybackLyricPair(winnerPb, b, targetWantsLive).pairScore -
      scorePlaybackLyricPair(winnerPb, a, targetWantsLive).pairScore,
  );

  const lyricCandidates = buildDistinctLyricCandidates(lrcsForWinner);
  const syncConfidence = computeSyncConfidence(
    override ?? null,
    winnerLrc,
    bestPair?.durDiff ?? null,
    bestPair?.liveMismatch ?? false,
  );

  return {
    primaryPlayback: winnerPb,
    orderedPlaybacks,
    bestLrc: winnerLrc,
    lyricCandidates,
    syncConfidence,
    syncDurationDiffSec:
      bestPair?.durDiff !== null && bestPair?.durDiff !== undefined
        ? Math.round(bestPair.durDiff)
        : undefined,
  };
}

/**
 * Picks the best matching LRC candidate when the user switches playback versions
 * in SongSetupModal or KaraokeStage, and rebuilds synchronized lyrics & melody bars!
 */
export function pickBestLyricCandidateForPlayback(
  candidates: LyricCandidate[],
  playback: PlaybackCandidate,
): { candidate: LyricCandidate; durDiff: number | null; confidence: SyncConfidence } | null {
  if (!candidates || candidates.length === 0) return null;

  const pbIsLive = isLikelyLivePlayback(playback);
  let best: { candidate: LyricCandidate; score: number; durDiff: number | null; liveMismatch: boolean } | null =
    null;

  for (const cand of candidates) {
    const durDiff = cand.duration ? Math.abs(playback.seconds - cand.duration) : null;
    const candIsLive = Boolean(cand.isLive);
    const liveMismatch = pbIsLive !== candIsLive;

    let score = cand.qualityScore ?? 0;
    if (durDiff !== null) {
      if (durDiff <= 2) score += 75;
      else if (durDiff <= 4) score += 55;
      else if (durDiff <= 7) score += 32;
      else if (durDiff <= 12) score += 10;
      else if (durDiff <= 20) score -= 22;
      else score -= 60;
    }
    if (liveMismatch) score -= 75;
    if ((cand.outOfOrderCount ?? 0) >= 2) score -= 50;

    if (!best || score > best.score) {
      best = { candidate: cand, score, durDiff, liveMismatch };
    }
  }

  if (!best) return null;
  const confidence: SyncConfidence =
    !best.liveMismatch &&
    (best.candidate.outOfOrderCount ?? 0) === 0 &&
    best.durDiff !== null &&
    best.durDiff <= 4
      ? 'high'
      : !best.liveMismatch && (best.durDiff === null || best.durDiff <= 10)
        ? 'medium'
        : 'low';

  return {
    candidate: best.candidate,
    durDiff: best.durDiff !== null ? Math.round(best.durDiff) : null,
    confidence,
  };
}

export function rebuildSongForPlayback(song: Song, playback: PlaybackCandidate): Song {
  const bestMatch = pickBestLyricCandidateForPlayback(song.lyricCandidates ?? [], playback);
  const fullDuration = Math.max(60, Math.round(playback.seconds || song.duration));

  if (!bestMatch || song.syncOverrideApplied) {
    return {
      ...song,
      youtubeVideoId: playback.videoId,
      duration: fullDuration,
      syncDurationDiffSec:
        song.lrcDurationSec !== undefined
          ? Math.round(Math.abs(fullDuration - song.lrcDurationSec))
          : song.syncDurationDiffSec,
    };
  }

  const lyrics = parseLrc(bestMatch.candidate.syncedLyrics, fullDuration, {
    allowPlainFallback: false,
  });
  const { notes, chords } = buildNotesAndChordsFromLyrics(
    lyrics,
    fullDuration,
    song.baseKeyIndex,
    song.mode,
  );

  return {
    ...song,
    youtubeVideoId: playback.videoId,
    duration: fullDuration,
    lyrics,
    notes,
    chords,
    selectedLrcId: bestMatch.candidate.id,
    lrcAlbumName: bestMatch.candidate.albumName,
    lrcDurationSec: bestMatch.candidate.duration ?? undefined,
    syncConfidence: bestMatch.confidence,
    syncDurationDiffSec: bestMatch.durDiff ?? undefined,
  };
}

/**
 * Searches ONLY FULL-LENGTH songs (>= 60s, ZERO 30-second previews!):
 * - Full-length synced LRC lyrics (LRCLIB, validated for chronological order & studio sync)
 * - Real studio playbacks paired jointly with the closest matching studio LRC!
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
    if (rec.duration && rec.duration < 60) continue;
    const baseTitle = normalizeText(rec.trackName.replace(/\(.*?\)/g, ''));
    const baseArtist = normalizeText(rec.artistName.split(',')[0] ?? rec.artistName);
    const key = `${baseTitle}::${baseArtist}`;
    const list = groupedLrc.get(key) ?? [];
    list.push(rec);
    groupedLrc.set(key, list);
  }

  const results: Array<{ entry: OnlineCatalogEntry; groupRecords: LrcLibRecord[]; refDuration?: number }> = [];
  const seenKeys = new Set<string>();

  for (const [groupKey, groupRecords] of groupedLrc.entries()) {
    seenKeys.add(groupKey);
    const sampleRec = groupRecords[0];

    // Prefer studio iTunes match for reference duration & artwork
    let matchedMeta: ItunesArtworkTrack | undefined;
    let bestMetaScore = 0.52;
    for (const mt of metadataTracks) {
      const titleSim = similarityScore(sampleRec.trackName, mt.trackName);
      const artistSim = similarityScore(sampleRec.artistName, mt.artistName);
      const livePenalty = LIVE_TEXT_REGEX.test(mt.trackName) ? -0.15 : 0;
      const combined = titleSim * 0.65 + artistSim * 0.35 + livePenalty;
      if (combined > bestMetaScore) {
        bestMetaScore = combined;
        matchedMeta = mt;
      }
    }

    const refDuration = matchedMeta?.trackTimeMillis
      ? matchedMeta.trackTimeMillis / 1000
      : undefined;

    const override = findSongSyncOverride('', sampleRec.trackName, sampleRec.artistName);
    const ranked = rankLrcRecords(
      groupRecords,
      refDuration,
      sampleRec.trackName,
      sampleRec.artistName,
      override?.preferredLrcId,
    );
    const bestEntry = ranked[0];
    if (!bestEntry || (!bestEntry.quality.isReliable && bestEntry.score < 0)) continue;
    const rec = bestEntry.rec;
    const lyricCandidates = buildDistinctLyricCandidates(ranked);

    let matchedAudius: AudiusTrack | undefined;
    let bestAudiusScore = 0.65;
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
      if (rec.duration && rec.duration > 60 && Math.abs(at.duration - rec.duration) > 10) {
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
      groupRecords,
      refDuration: refDuration ?? duration,
      entry: {
        id: `online-lrc-${rec.id}`,
        title: rec.trackName,
        artist: rec.artistName,
        album: rec.albumName,
        genre: matchedMeta?.primaryGenreName || matchedAudius?.genre || 'Catálogo Online',
        duration,
        syncedLyrics: override?.customSyncedLyrics ?? rec.syncedLyrics ?? null,
        plainLyrics: rec.plainLyrics ?? null,
        hasSyncedLyrics: Boolean(override?.customSyncedLyrics ?? rec.syncedLyrics),
        firstLyricSec: Math.round(bestEntry.firstSec),
        audioUrl,
        audioMode,
        coverUrl,
        lyricCandidates,
        selectedLrcId: rec.id,
        lrcAlbumName: rec.albumName,
        lrcDurationSec: rec.duration ? Math.round(rec.duration) : undefined,
        syncOverrideApplied: Boolean(override),
        syncOverrideNote: override?.note,
        defaultLyricDelaySec: override?.lyricDelaySec,
      },
    });

    if (results.length >= 16) break;
  }

  // Enrich the top online search results with jointly paired studio playbacks in parallel!
  const topToEnrich = results.slice(0, 6);
  await Promise.all(
    topToEnrich.map(async (item) => {
      const { entry, groupRecords, refDuration } = item;
      if (entry.audioMode === 'full') return;
      const playbacks = await searchStudioPlaybacks(entry.title, entry.artist, refDuration ?? entry.duration);
      if (playbacks.length === 0) return;

      const override = findSongSyncOverride(entry.id, entry.title, entry.artist);
      const paired = selectBestPlaybackAndLyricPair(
        playbacks,
        groupRecords,
        entry.title,
        entry.artist,
        refDuration ?? entry.duration,
        override,
      );

      entry.youtubeVideoId = paired.primaryPlayback.videoId;
      entry.playbackCandidates = paired.orderedPlaybacks;
      entry.duration = Math.max(65, Math.round(paired.primaryPlayback.seconds || entry.duration));
      entry.audioMode = 'youtube_playback';
      entry.syncConfidence = paired.syncConfidence;
      entry.syncDurationDiffSec = paired.syncDurationDiffSec;
      if (paired.bestLrc) {
        entry.syncedLyrics = override?.customSyncedLyrics ?? paired.bestLrc.rec.syncedLyrics ?? entry.syncedLyrics;
        entry.selectedLrcId = paired.bestLrc.rec.id;
        entry.lrcAlbumName = paired.bestLrc.rec.albumName;
        entry.lrcDurationSec = paired.bestLrc.rec.duration
          ? Math.round(paired.bestLrc.rec.duration)
          : undefined;
        entry.firstLyricSec = Math.round(paired.bestLrc.firstSec);
      }
      if (paired.lyricCandidates.length > 0) {
        entry.lyricCandidates = paired.lyricCandidates;
      }
      if (!entry.coverUrl && paired.primaryPlayback.thumbnail) {
        entry.coverUrl = paired.primaryPlayback.thumbnail;
      }
    }),
  );

  // ONLY return songs that have REAL studio playback or full Audius audio (never fake piano/synth!)
  const realAudioOnly = results
    .map((r) => r.entry)
    .filter((r) => r.audioMode === 'youtube_playback' || r.audioMode === 'full');

  const confWeight: Record<SyncConfidence, number> = {
    verified: 40,
    high: 30,
    medium: 18,
    low: 0,
  };

  realAudioOnly.sort((a, b) => {
    const scoreOf = (x: OnlineCatalogEntry) =>
      (x.audioMode === 'youtube_playback' ? 12 : 10) +
      (x.syncConfidence ? confWeight[x.syncConfidence] : 0);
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

  const fullDuration = Math.max(60, entry.duration);
  // Strictly parse timed LRC only for online songs (never fake evenly-spaced plain text!)
  const lyrics = entry.syncedLyrics
    ? parseLrc(entry.syncedLyrics, fullDuration, { allowPlainFallback: false })
    : [];

  const { notes, chords } = buildNotesAndChordsFromLyrics(
    lyrics,
    fullDuration,
    baseKeyIndex,
    mode,
  );

  const modeDesc =
    entry.audioMode === 'youtube_playback'
      ? 'Playback de Estúdio (Versão Original) + letra sincronizada verificada.'
      : 'Áudio completo sem anúncios (Audius) + letra sincronizada.';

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
    selectedLrcId: entry.selectedLrcId,
    lrcAlbumName: entry.lrcAlbumName,
    lrcDurationSec: entry.lrcDurationSec,
    syncConfidence: entry.syncConfidence,
    syncDurationDiffSec: entry.syncDurationDiffSec,
    syncOverrideApplied: entry.syncOverrideApplied,
    syncOverrideNote: entry.syncOverrideNote,
    defaultLyricDelaySec: entry.defaultLyricDelaySec,
  };
}

/**
 * Loads a complete Song directly from any of the 1,000 Karaoke catalog entries:
 * 1. Checks curated sync overrides (applied from user GitHub Issue reports).
 * 2. Resolves studio reference duration (iTunes + enhanced multi-endpoint LRCLIB) FIRST.
 * 3. Fetches real studio playbacks WITH that exact reference duration.
 * 4. Runs Joint (Playback x LRC) Pair Optimization enforcing duration proximity,
 *    studio/live parity, and chronological lyric order!
 */
export async function loadSongFromTop200Item(item: TopKaraokeItem): Promise<Song | null> {
  const shortArtist = (item.artist.split('&')[0] ?? item.artist).split('/')[0]?.trim() ?? item.artist;
  const query = `${item.title} ${shortArtist}`;
  const override = findSongSyncOverride(item.id, item.title, item.artist);

  // Stage 1: Fetch studio metadata & LRCLIB records in parallel to get exact studio reference duration
  const [metadataTracks, initialLrcRecords] = await Promise.all([
    searchMetadataOnly(query),
    searchLrcLibEnhanced(item.title, shortArtist, undefined, override?.preferredLrcId),
  ]);

  // Pick studio iTunes match (penalize live tracks unless title asks for live)
  const targetWantsLive = LIVE_TEXT_REGEX.test(item.title);
  let matchedMeta: ItunesArtworkTrack | undefined;
  let bestMetaScore = 0.45;
  for (const mt of metadataTracks) {
    const titleSim = similarityScore(item.title, mt.trackName);
    const artistSim = similarityScore(shortArtist, mt.artistName);
    const liveAdj = !targetWantsLive && LIVE_TEXT_REGEX.test(mt.trackName) ? -0.2 : 0;
    const score = titleSim * 0.65 + artistSim * 0.35 + liveAdj;
    if (score > bestMetaScore) {
      bestMetaScore = score;
      matchedMeta = mt;
    }
  }

  const itunesRefDuration =
    matchedMeta?.trackTimeMillis && matchedMeta.trackTimeMillis >= 60000
      ? matchedMeta.trackTimeMillis / 1000
      : undefined;

  // Also check top reliable studio LRC duration as fallback/confirmation
  const preliminaryLrcRank = rankLrcRecords(
    initialLrcRecords,
    itunesRefDuration,
    item.title,
    shortArtist,
    override?.preferredLrcId,
  );
  const topReliableLrc = preliminaryLrcRank.find((r) => r.quality.isReliable && r.score >= 10);
  const studioRefDuration =
    override?.playbackDurationSec ??
    itunesRefDuration ??
    (topReliableLrc?.rec.duration && topReliableLrc.rec.duration >= 60
      ? topReliableLrc.rec.duration
      : undefined);

  // Stage 2: Fetch studio playbacks WITH exact refDuration + exact LRCLIB /api/get lookup in parallel!
  const [playbacks, exactLrc] = await Promise.all([
    searchStudioPlaybacks(item.title, shortArtist, studioRefDuration),
    studioRefDuration
      ? fetchLrcLibExact(
          item.title.replace(/\(.*?\)/g, '').trim(),
          shortArtist,
          studioRefDuration,
        )
      : Promise.resolve(null),
  ]);

  const allLrcRecords = dedupeLrcRecords([exactLrc, initialLrcRecords]);

  if (playbacks.length === 0 && !override?.youtubeVideoId) {
    // Fallback for static-only hosting (without /api/playback-search): check full-length Audius audio
    const audiusResult = await searchAudiusFullTracks(query);
    const matchedAudius = audiusResult.tracks.find(
      (t) =>
        t.duration >= 65 &&
        similarityScore(item.title, t.title) >= 0.65 &&
        !/\b(remix|slowed|sped up|nightcore|8d)\b/i.test(t.title),
    );
    if (!matchedAudius) return null;

    const rankedLrc = rankLrcRecords(
      allLrcRecords,
      matchedAudius.duration,
      item.title,
      shortArtist,
      override?.preferredLrcId,
    );
    const verifiedRanked = rankedLrc.filter((r) => r.score >= 0 && r.quality.isReliable);
    const bestLrc = verifiedRanked[0] ?? rankedLrc.find((r) => r.score >= -10);
    const lyricCandidates = buildDistinctLyricCandidates(
      verifiedRanked.length > 0 ? verifiedRanked : rankedLrc,
    );

    const entry: OnlineCatalogEntry = {
      id: item.id,
      title: item.title,
      artist: item.artist,
      genre: item.genre,
      duration: Math.max(65, Math.round(matchedAudius.duration)),
      syncedLyrics: override?.customSyncedLyrics ?? bestLrc?.rec.syncedLyrics ?? null,
      plainLyrics: bestLrc?.rec.plainLyrics ?? null,
      hasSyncedLyrics: Boolean(override?.customSyncedLyrics ?? bestLrc?.rec.syncedLyrics),
      firstLyricSec: bestLrc ? Math.round(bestLrc.firstSec) : undefined,
      audioUrl: `${audiusResult.host}/v1/tracks/${matchedAudius.id}/stream?app_name=KaraOque`,
      audioMode: 'full',
      coverUrl: matchedAudius.artwork?.['480x480'] ?? matchedAudius.artwork?.['150x150'],
      lyricCandidates,
      selectedLrcId: bestLrc?.rec.id,
      lrcAlbumName: bestLrc?.rec.albumName,
      lrcDurationSec: bestLrc?.rec.duration ? Math.round(bestLrc.rec.duration) : undefined,
      syncConfidence: override?.verified ? 'verified' : bestLrc?.quality.isReliable ? 'medium' : 'low',
      syncOverrideApplied: Boolean(override),
      syncOverrideNote: override?.note,
      defaultLyricDelaySec: override?.lyricDelaySec,
    };

    return onlineEntryToSong(entry, {
      id: item.id,
      bpm: item.bpm,
      baseKeyIndex: item.baseKeyIndex,
      mode: item.mode,
    });
  }

  // Stage 3: Joint (Playback x LRC) Pair Optimization!
  const paired = selectBestPlaybackAndLyricPair(
    playbacks,
    allLrcRecords,
    item.title,
    shortArtist,
    studioRefDuration,
    override,
  );

  const primaryPlayback = paired.primaryPlayback;
  const bestLrc = paired.bestLrc;
  const fullDuration = Math.max(
    65,
    Math.round(primaryPlayback.seconds || studioRefDuration || 210),
  );

  const coverUrl =
    matchedMeta?.artworkUrl100?.replace('100x100bb', '300x300bb') ??
    primaryPlayback.thumbnail;

  // Reject clearly wrong-song LRCs rather than showing unrelated or scrambled lyrics
  const usableSyncedLyrics =
    override?.customSyncedLyrics ??
    (bestLrc && bestLrc.score >= -15 ? bestLrc.rec.syncedLyrics ?? null : null);

  const entry: OnlineCatalogEntry = {
    id: item.id,
    title: item.title,
    artist: item.artist,
    genre: item.genre,
    duration: fullDuration,
    syncedLyrics: usableSyncedLyrics,
    plainLyrics: bestLrc?.rec.plainLyrics ?? null,
    hasSyncedLyrics: Boolean(usableSyncedLyrics),
    firstLyricSec: bestLrc ? Math.round(bestLrc.firstSec) : undefined,
    audioMode: 'youtube_playback',
    coverUrl,
    youtubeVideoId: primaryPlayback.videoId,
    playbackCandidates: paired.orderedPlaybacks,
    lyricCandidates: paired.lyricCandidates,
    selectedLrcId: bestLrc?.rec.id,
    lrcAlbumName: bestLrc?.rec.albumName,
    lrcDurationSec: bestLrc?.rec.duration ? Math.round(bestLrc.rec.duration) : undefined,
    syncConfidence: paired.syncConfidence,
    syncDurationDiffSec: paired.syncDurationDiffSec,
    syncOverrideApplied: Boolean(override),
    syncOverrideNote: override?.note,
    defaultLyricDelaySec: override?.lyricDelaySec,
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
      isLive: item.isLive,
      outOfOrderCount: item.quality.outOfOrderCount,
    });

    if (unique.length >= 6) break;
  }

  return unique;
}
