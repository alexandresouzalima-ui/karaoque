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

export const SYNC_OVERRIDES_UPDATED_EVENT = 'karaoque:sync-overrides-updated';

const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

/**
 * Curated sync overrides registry loaded from songSyncOverrides.json (bundled baseline)
 * and dynamically enriched from /api/sync-overrides so newly auto-merged fixes go live
 * in seconds without waiting for a full Vercel rebuild.
 */
export const SONG_SYNC_OVERRIDES: Record<string, SongSyncOverride> =
  overridesData as Record<string, SongSyncOverride>;

let activeSyncOverrides: Record<string, SongSyncOverride> = { ...SONG_SYNC_OVERRIDES };
let activeOverridesFingerprint = JSON.stringify(activeSyncOverrides);

export function getActiveSyncOverrides(): Record<string, SongSyncOverride> {
  return activeSyncOverrides;
}

export async function refreshLiveSyncOverrides(): Promise<Record<string, SongSyncOverride>> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return activeSyncOverrides;
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${API_BASE}/api/sync-overrides`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return activeSyncOverrides;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return activeSyncOverrides;

    const json = (await res.json()) as { overrides?: Record<string, SongSyncOverride> };
    const remote = json?.overrides;
    if (!remote || typeof remote !== 'object' || Array.isArray(remote)) {
      return activeSyncOverrides;
    }

    const merged: Record<string, SongSyncOverride> = { ...SONG_SYNC_OVERRIDES };
    for (const [key, entry] of Object.entries(remote)) {
      if (!entry || typeof entry !== 'object') continue;
      const existing = merged[key];
      if (
        !existing ||
        !existing.updatedAt ||
        (entry.updatedAt && entry.updatedAt >= existing.updatedAt)
      ) {
        merged[key] = entry;
      }
    }

    const nextFingerprint = JSON.stringify(merged);
    if (nextFingerprint !== activeOverridesFingerprint) {
      activeSyncOverrides = merged;
      activeOverridesFingerprint = nextFingerprint;
      window.dispatchEvent(new CustomEvent(SYNC_OVERRIDES_UPDATED_EVENT));
    }
  } catch {
    // Offline or static-only hosting (e.g. GitHub Pages) — keep bundled overrides silently
  }

  return activeSyncOverrides;
}

export function findSongSyncOverride(
  songId: string,
  title: string,
  artist: string,
): SongSyncOverride | null {
  if (activeSyncOverrides[songId]) {
    return activeSyncOverrides[songId];
  }
  const normKey = normalizeOverrideKey(title, artist);
  if (activeSyncOverrides[normKey]) {
    return activeSyncOverrides[normKey];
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
