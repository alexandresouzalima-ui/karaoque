import { PlaybackCandidate } from '../types/karaoke';
import overridesData from './songSyncOverrides.json';

export interface SongSyncOverride {
  /** Exact catalog id (e.g. "cat-68-500-graus") or normalized "title::artist" key */
  songTitle?: string;
  songArtist?: string;
  youtubeVideoId?: string;
  playbackTitle?: string;
  playbackAuthor?: string;
  playbackDurationSec?: number;
  /** Preferred verified LRCLIB record ID */
  preferredLrcId?: number;
  /** Optional custom curated .lrc content when LRCLIB needs a manual fix */
  customSyncedLyrics?: string;
  /** Calibrated lyric delay in seconds (positive delays lyrics, negative advances lyrics) */
  lyricDelaySec?: number;
  /** Marks the song as manually verified by the KaraOque team */
  verified?: boolean;
  /** Reference note (e.g. GitHub Issue # and description of the fix) */
  note?: string;
  issueNumber?: number;
  updatedAt?: string;
}

export function normalizeOverrideKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\(.*?\)/g, ' ')
      .replace(/\b(e|and|feat|ft)\b/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const shortArtist = (artist.split('&')[0] ?? artist).split(',')[0] ?? artist;
  return `${clean(title)}::${clean(shortArtist)}`;
}

/**
 * Curated sync overrides registry loaded from songSyncOverrides.json.
 * Updated automatically via GitHub Action PRs (auto-sync-triage.yml) whenever users report
 * out-of-sync songs via the Alert button, or manually by the KaraOque team.
 */
export const SONG_SYNC_OVERRIDES: Record<string, SongSyncOverride> =
  overridesData as Record<string, SongSyncOverride>;

export function findSongSyncOverride(
  songId: string,
  title: string,
  artist: string,
): SongSyncOverride | null {
  if (SONG_SYNC_OVERRIDES[songId]) {
    return SONG_SYNC_OVERRIDES[songId];
  }
  const normKey = normalizeOverrideKey(title, artist);
  if (SONG_SYNC_OVERRIDES[normKey]) {
    return SONG_SYNC_OVERRIDES[normKey];
  }
  return null;
}

export function buildOverridePlaybackCandidate(
  override: SongSyncOverride,
  fallbackTitle: string,
  fallbackArtist: string,
  fallbackDuration: number,
): PlaybackCandidate | null {
  if (!override.youtubeVideoId) return null;
  return {
    videoId: override.youtubeVideoId,
    title: override.playbackTitle ?? `${fallbackTitle} (Playback Verificado)`,
    author: override.playbackAuthor ?? fallbackArtist,
    seconds: override.playbackDurationSec ?? fallbackDuration,
    score: 999,
    isOfficial: true,
    isLive: false,
    hasLyricsOverlay: false,
  };
}
