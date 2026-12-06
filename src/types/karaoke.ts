export type MusicalMode = 'Maior' | 'Menor';

export type Difficulty = 'Fácil' | 'Médio' | 'Difícil';

export type SongSource = 'demo' | 'imported' | 'online';

export type OnlineAudioMode = 'youtube_playback' | 'full' | 'synth';

export type SyncConfidence = 'verified' | 'high' | 'medium' | 'low';

export type SyncIssueType =
  | 'lyrics_early'
  | 'lyrics_late'
  | 'lyrics_out_of_order'
  | 'wrong_lyrics'
  | 'wrong_playback';

export interface PlaybackCandidate {
  videoId: string;
  title: string;
  author: string;
  seconds: number;
  thumbnail?: string;
  score?: number;
  isOfficial?: boolean;
  isLive?: boolean;
  hasLyricsOverlay?: boolean;
}

export interface LyricCandidate {
  id: number;
  albumName: string;
  firstLinePreview: string;
  firstLyricSec: number;
  duration: number | null;
  syncedLyrics: string;
  isLive?: boolean;
  qualityScore?: number;
  outOfOrderCount?: number;
}

export interface MelodyNote {
  /** Start time in seconds */
  start: number;
  /** Duration in seconds */
  duration: number;
  /** Target MIDI note number (e.g. 60 = C4) */
  midi: number;
  /** Syllable or word sung on this note */
  lyric: string;
}

export interface ChordEvent {
  start: number;
  duration: number;
  /** Array of MIDI notes for the accompaniment chord */
  notes: number[];
  /** Optional bass root MIDI note */
  bass?: number;
}

export interface LyricLine {
  start: number;
  end: number;
  text: string;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  genre: string;
  difficulty: Difficulty;
  source: SongSource;
  bpm: number;
  duration: number;
  /** Pitch class 0-11 (0 = C, 1 = C#, ..., 11 = B) */
  baseKeyIndex: number;
  mode: MusicalMode;
  accentFrom: string;
  accentTo: string;
  description: string;
  notes: MelodyNote[];
  chords: ChordEvent[];
  lyrics: LyricLine[];
  /** Optional album artwork for online catalog tracks */
  coverUrl?: string;
  /** Present when source === 'imported' or 'online' */
  audioUrl?: string;
  audioBuffer?: AudioBuffer;
  /** Describes how online audio plays (real studio YouTube playback or full Audius stream) */
  onlineAudioMode?: OnlineAudioMode;
  /** Primary studio playback YouTube videoId for official IFrame Player */
  youtubeVideoId?: string;
  /** Alternative studio playback candidates user can switch between */
  playbackCandidates?: PlaybackCandidate[];
  /** Alternative synced LRC lyric versions from LRCLIB so user can verify/switch before singing */
  lyricCandidates?: LyricCandidate[];
  /** Metadata about the active synced lyrics & automatic pairing quality */
  selectedLrcId?: number;
  lrcAlbumName?: string;
  lrcDurationSec?: number;
  syncConfidence?: SyncConfidence;
  syncDurationDiffSec?: number;
  syncOverrideApplied?: boolean;
  syncOverrideNote?: string;
  defaultLyricDelaySec?: number;
}

export interface SyncReportPayload {
  songId: string;
  songTitle: string;
  songArtist: string;
  songGenre: string;
  songSource: SongSource;
  issueType: SyncIssueType;
  comment?: string;
  suggestedDelaySec?: number | null;
  reportedAtPlaybackSec?: number | null;
  youtubeVideoId?: string | null;
  playbackTitle?: string | null;
  playbackAuthor?: string | null;
  playbackDurationSec?: number | null;
  lrcId?: number | null;
  lrcAlbumName?: string | null;
  lrcDurationSec?: number | null;
  firstLyricSec?: number | null;
  lyricsCount?: number;
  syncConfidence?: SyncConfidence | null;
  syncDurationDiffSec?: number | null;
  reporterName?: string;
}

export interface ReportedSongWatch {
  songId: string;
  songKey: string;
  songTitle: string;
  songArtist: string;
  issueType: SyncIssueType;
  issueNumber?: number;
  reportedAt: number;
}

export interface SyncFixNotification {
  id: string;
  songId: string;
  songKey: string;
  songTitle: string;
  songArtist: string;
  note?: string;
  issueNumber?: number;
  updatedAt?: string;
  isPersonalReport: boolean;
}

export interface SessionConfig {
  song: Song;
  /** Semitone shift from -6 to +6 */
  semitoneShift: number;
  /** Whether the synthesized melody guide plays softly during demo songs */
  vocalGuide: boolean;
  /** Volume of backing track (0..1) */
  backingVolume: number;
  /** Optional chosen microphone deviceId */
  micDeviceId?: string;
  /** Optional selected studio playback videoId override */
  selectedYoutubeVideoId?: string;
  /** Real-time Mid-Side vocal reduction on imported stereo MP3/WAV tracks */
  removeVocals?: boolean;
  /** Pre-song countdown duration in seconds (0, 3, or 5) */
  countdownSeconds?: number;
}

export interface PlaybackDefaults {
  defaultSemitoneShift: number;
  defaultBackingVolume: number;
  defaultVocalGuide: boolean;
  defaultRemoveVocals: boolean;
  countdownSeconds: 0 | 3 | 5;
  micDeviceId?: string;
  /** Automatically approve & reuse microphone across songs without re-prompting */
  autoApproveMic: boolean;
  /** Persisted flag indicating the user already approved microphone access */
  micApproved: boolean;
}

export type PitchQuality = 'perfect' | 'good' | 'almost' | 'off' | 'silent';

export interface PitchReading {
  /** Detected frequency in Hz, or null when silent/unvoiced */
  frequency: number | null;
  /** Continuous MIDI value (can be fractional, e.g. 60.25), or null */
  midi: number | null;
  /** Signal clarity (0..1) */
  clarity: number;
  /** RMS microphone volume (0..1) */
  volume: number;
  /** Timestamp in ms */
  timestamp: number;
}

export interface VoiceTrailPoint {
  time: number;
  midi: number;
  quality: PitchQuality;
}

export interface TimelineBucket {
  time: number;
  accuracy: number; // 0..100
}

export interface ScoreSnapshot {
  /** Overall 0 to 100 score */
  score: number;
  /** Current consecutive tuned frames/notes */
  combo: number;
  maxCombo: number;
  perfectSamples: number;
  goodSamples: number;
  almostSamples: number;
  offSamples: number;
  totalActiveSamples: number;
  /** Latest instant evaluation */
  lastQuality: PitchQuality;
  /** Signed cents error relative to target note (negative = flat, positive = sharp) */
  lastCentsError: number | null;
  /** Current active target MIDI (transposed), if any */
  activeTargetMidi: number | null;
  /** Accuracy over time buckets for final graph */
  timeline: TimelineBucket[];
}

export interface SongResult {
  song: Song;
  semitoneShift: number;
  snapshot: ScoreSnapshot;
  completedAt: number;
}

export interface RankingEntry {
  id: string;
  playerName: string;
  songId: string;
  songTitle: string;
  artist: string;
  score: number;
  grade: string;
  semitoneShift: number;
  createdAt: number;
}
