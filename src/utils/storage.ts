import {
  PlaybackDefaults,
  RankingEntry,
  ReportedSongWatch,
  Song,
} from '../types/karaoke';

const BEST_SCORES_KEY = 'karaoque_best_scores_v1';
const FAVORITES_KEY = 'karaoque_favorites_v1';
const PLAY_COUNTS_KEY = 'karaoque_play_counts_v1';
const RANKING_KEY = 'karaoque_ranking_v1';
const SAVED_ONLINE_SONGS_KEY = 'karaoque_saved_online_songs_v9';
const LYRIC_DELAYS_KEY = 'karaoque_lyric_delays_v1';
const PLAYBACK_DEFAULTS_KEY = 'karaoque_playback_defaults_v1';
const REPORTED_SONGS_KEY = 'karaoque_reported_songs_v1';
const DISMISSED_NOTIFS_KEY = 'karaoque_dismissed_notifs_v1';

export const SYNC_REPORTS_UPDATED_EVENT = 'karaoque:sync-reports-updated';

export const DEFAULT_PLAYBACK_SETTINGS: PlaybackDefaults = {
  defaultSemitoneShift: 0,
  defaultBackingVolume: 0.8,
  defaultVocalGuide: true,
  defaultRemoveVocals: false,
  countdownSeconds: 3,
  micDeviceId: undefined,
  autoApproveMic: true,
  micApproved: false,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota/private mode errors
  }
}

export function loadBestScores(): Record<string, number> {
  return safeReadJson<Record<string, number>>(BEST_SCORES_KEY, {});
}

export function saveBestScores(scores: Record<string, number>): void {
  safeWriteJson(BEST_SCORES_KEY, scores);
}

export function loadFavoriteIds(): string[] {
  return safeReadJson<string[]>(FAVORITES_KEY, []);
}

export function saveFavoriteIds(ids: string[]): void {
  safeWriteJson(FAVORITES_KEY, ids);
}

export function loadPlayCounts(): Record<string, number> {
  return safeReadJson<Record<string, number>>(PLAY_COUNTS_KEY, {});
}

export function savePlayCounts(counts: Record<string, number>): void {
  safeWriteJson(PLAY_COUNTS_KEY, counts);
}

export function loadRanking(): RankingEntry[] {
  return safeReadJson<RankingEntry[]>(RANKING_KEY, []);
}

export function saveRanking(entries: RankingEntry[]): void {
  safeWriteJson(RANKING_KEY, entries);
}

export function loadSavedOnlineSongs(): Song[] {
  return safeReadJson<Song[]>(SAVED_ONLINE_SONGS_KEY, []);
}

export function saveOnlineSongs(songs: Song[]): void {
  // Strip any non-serializable AudioBuffer just in case
  const serializable = songs.map((s) => {
    const { audioBuffer: _ignored, ...rest } = s;
    return rest;
  });
  safeWriteJson(SAVED_ONLINE_SONGS_KEY, serializable);
}

export function loadLyricDelays(): Record<string, number> {
  return safeReadJson<Record<string, number>>(LYRIC_DELAYS_KEY, {});
}

export function saveLyricDelays(delays: Record<string, number>): void {
  safeWriteJson(LYRIC_DELAYS_KEY, delays);
}

export function loadPlaybackDefaults(): PlaybackDefaults {
  const saved = safeReadJson<Partial<PlaybackDefaults>>(PLAYBACK_DEFAULTS_KEY, {});
  return {
    ...DEFAULT_PLAYBACK_SETTINGS,
    ...saved,
  };
}

export function savePlaybackDefaults(defaults: PlaybackDefaults): void {
  safeWriteJson(PLAYBACK_DEFAULTS_KEY, defaults);
}

export function loadReportedSongs(): ReportedSongWatch[] {
  return safeReadJson<ReportedSongWatch[]>(REPORTED_SONGS_KEY, []);
}

export function saveReportedSongs(items: ReportedSongWatch[]): void {
  safeWriteJson(REPORTED_SONGS_KEY, items.slice(0, 50));
}

export function registerReportedSongWatch(watch: ReportedSongWatch): void {
  const existing = loadReportedSongs().filter((item) => item.songKey !== watch.songKey);
  saveReportedSongs([watch, ...existing]);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_REPORTS_UPDATED_EVENT));
  }
}

export function loadDismissedNotificationIds(): string[] {
  return safeReadJson<string[]>(DISMISSED_NOTIFS_KEY, []);
}

export function saveDismissedNotificationIds(ids: string[]): void {
  safeWriteJson(DISMISSED_NOTIFS_KEY, ids.slice(-200));
}
