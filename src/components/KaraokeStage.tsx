import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Flag,
  Mic,
  AlertTriangle,
  Flame,
  Loader2,
  Crosshair,
  Rewind,
  FastForward,
  ListMusic,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  ScoreSnapshot,
  SessionConfig,
  SongResult,
} from '../types/karaoke';
import { MicrophonePitchDetector } from '../audio/pitchDetector';
import { KaraokeScoringEngine } from '../audio/scoringEngine';
import { SongPlayer } from '../audio/songPlayer';
import { StudioYouTubePlayer } from '../audio/youtubePlayer';
import {
  formatDuration,
  formatKeyShort,
  formatSemitoneShift,
  midiToNoteName,
  unlockAudioContext,
} from '../utils/musicTheory';
import { TheVoiceStage } from './TheVoiceStage';
import { SyncReportModal } from './SyncReportModal';
import { rebuildSongForPlayback } from '../services/musicDatabase';

interface KaraokeStageProps {
  config: SessionConfig;
  initialLyricDelay?: number;
  onSaveLyricDelay?: (songId: string, delaySec: number) => void;
  onMicApproved?: () => void;
  onExit: () => void;
  onFinish: (result: SongResult) => void;
}

const INITIAL_SNAPSHOT: ScoreSnapshot = {
  score: 0,
  combo: 0,
  maxCombo: 0,
  perfectSamples: 0,
  goodSamples: 0,
  almostSamples: 0,
  offSamples: 0,
  totalActiveSamples: 0,
  lastQuality: 'silent',
  lastCentsError: null,
  activeTargetMidi: null,
  timeline: [],
};

export function KaraokeStage({
  config,
  initialLyricDelay = 0,
  onSaveLyricDelay,
  onMicApproved,
  onExit,
  onFinish,
}: KaraokeStageProps) {
  const { song: initialSong, semitoneShift } = config;
  const playbackList = useMemo(() => {
    const cands = initialSong.playbackCandidates ?? [];
    const initialId = config.selectedYoutubeVideoId ?? initialSong.youtubeVideoId;
    if (!initialId) return [];
    const ordered = cands.filter((c) => c.videoId === initialId);
    const rest = cands.filter((c) => c.videoId !== initialId);
    if (ordered.length > 0) return [...ordered, ...rest];
    return [
      { videoId: initialId, title: initialSong.title, author: initialSong.artist, seconds: initialSong.duration },
      ...rest,
    ];
  }, [config.selectedYoutubeVideoId, initialSong]);

  const usesYouTubePlayback = playbackList.length > 0;
  const [playbackIdx, setPlaybackIdx] = useState(0);
  const activePlayback = playbackList[playbackIdx] ?? null;

  // Automatically re-pair lyrics & melody bars whenever the user switches playback version!
  const song = useMemo(() => {
    if (!activePlayback || playbackIdx === 0) return initialSong;
    return rebuildSongForPlayback(initialSong, activePlayback);
  }, [activePlayback, initialSong, playbackIdx]);

  const initialCountdown = config.countdownSeconds ?? 3;
  const [countdown, setCountdown] = useState<number | null>(initialCountdown);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [needsTapToStart, setNeedsTapToStart] = useState(false);
  const [tapAttempted, setTapAttempted] = useState(false);
  const [vocalGuideOn, setVocalGuideOn] = useState(config.vocalGuide);
  const [micReady, setMicReady] = useState(false);
  const [allowNoMic, setAllowNoMic] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const [lyricDelaySec, setLyricDelaySec] = useState(initialLyricDelay);
  const [versePickerOpen, setVersePickerOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const lyricDelayRef = useRef(initialLyricDelay);

  const [uiAudioTime, setUiAudioTime] = useState(0);
  const [uiDuration, setUiDuration] = useState(activePlayback?.seconds ?? song.duration);
  const [micVolume, setMicVolume] = useState(0);
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ScoreSnapshot>(INITIAL_SNAPSHOT);
  const [peakScore, setPeakScore] = useState(0);

  const detectorRef = useRef<MicrophonePitchDetector | null>(null);
  const playerRef = useRef<SongPlayer | null>(null);
  const ytPlayerRef = useRef<StudioYouTubePlayer | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const scorerRef = useRef<KaraokeScoringEngine | null>(null);
  const finishedRef = useRef(false);
  const playbackRequestedRef = useRef(false);
  const ytReadyRef = useRef(false);
  const isPlayingRef = useRef(false);
  const inCountdownRef = useRef(initialCountdown > 0);
  const autoplayRetryRef = useRef<number | null>(null);
  const autoplayWatchdogRef = useRef<number | null>(null);

  const clearAutoplayWatchdog = useCallback(() => {
    if (autoplayRetryRef.current !== null) {
      window.clearTimeout(autoplayRetryRef.current);
      autoplayRetryRef.current = null;
    }
    if (autoplayWatchdogRef.current !== null) {
      window.clearTimeout(autoplayWatchdogRef.current);
      autoplayWatchdogRef.current = null;
    }
  }, []);

  const scheduleAutoplayWatchdog = useCallback(
    (delayMs = 4200) => {
      clearAutoplayWatchdog();
      // Silent retry after 1.1s before ever bothering the user
      autoplayRetryRef.current = window.setTimeout(() => {
        if (!isPlayingRef.current && !finishedRef.current && playbackRequestedRef.current) {
          if (usesYouTubePlayback && ytReadyRef.current && ytPlayerRef.current) {
            const st = ytPlayerRef.current.getPlayerState();
            if (st !== 1 && st !== 3) {
              ytPlayerRef.current.play(0, config.backingVolume);
            }
          }
        }
      }, 1100);

      // Only show "Tocar Música Agora" if truly hard-blocked after 4.2s (NOT while buffering!)
      autoplayWatchdogRef.current = window.setTimeout(() => {
        if (isPlayingRef.current || finishedRef.current || !playbackRequestedRef.current) return;
        if (usesYouTubePlayback && ytPlayerRef.current) {
          const st = ytPlayerRef.current.getPlayerState();
          const curTime = ytPlayerRef.current.getCurrentTime();
          // 1 = PLAYING, 3 = BUFFERING — do NOT interrupt if playing or buffering!
          if (st === 1 || st === 3 || curTime > 0.15) return;
        }
        setIsBuffering(false);
        setNeedsTapToStart(true);
      }, delayMs);
    },
    [clearAutoplayWatchdog, config.backingVolume, usesYouTubePlayback],
  );

  const updateLyricDelay = useCallback(
    (nextDelay: number) => {
      const clamped = Math.round(Math.max(-360, Math.min(360, nextDelay)) * 10) / 10;
      lyricDelayRef.current = clamped;
      setLyricDelaySec(clamped);
      onSaveLyricDelay?.(song.id, clamped);
    },
    [onSaveLyricDelay, song.id],
  );

  const getActiveAudioTime = useCallback((): number => {
    if (usesYouTubePlayback && ytPlayerRef.current) {
      return ytPlayerRef.current.getCurrentTime();
    }
    return playerRef.current?.getCurrentTime() ?? uiAudioTime;
  }, [uiAudioTime, usesYouTubePlayback]);

  const handleSnapToLine = useCallback(
    (lineStartSec: number, resetScore = false) => {
      const currentAudio = getActiveAudioTime();
      const nextDelay = currentAudio - lineStartSec;
      updateLyricDelay(nextDelay);
      if (resetScore) {
        scorerRef.current?.reset();
        setSnapshot(INITIAL_SNAPSHOT);
        setPeakScore(0);
      }
      setVersePickerOpen(false);
    },
    [getActiveAudioTime, updateLyricDelay],
  );

  const handleSnapLyricsNow = useCallback(() => {
    const firstLyricStart = song.lyrics[0]?.start ?? song.notes[0]?.start ?? 0;
    handleSnapToLine(firstLyricStart, true);
  }, [handleSnapToLine, song.lyrics, song.notes]);

  const finishSession = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    playerRef.current?.stop();
    ytPlayerRef.current?.stop();
    detectorRef.current?.stop();

    const finalSnap = scorerRef.current?.getSnapshot(true) ?? INITIAL_SNAPSHOT;
    onFinish({
      song,
      semitoneShift,
      snapshot: finalSnap,
      completedAt: Date.now(),
    });
  }, [onFinish, semitoneShift, song]);

  const handleSwitchPlayback = useCallback(() => {
    if (playbackList.length <= 1) return;
    setPlaybackError(null);
    // Reset manual lyric delay when switching to a different video so old offset doesn't desync it
    lyricDelayRef.current = 0;
    setLyricDelaySec(0);
    setPlaybackIdx((idx) => (idx + 1) % playbackList.length);
  }, [playbackList.length]);

  const handleOpenSyncReport = useCallback(() => {
    // Pause playback smoothly so the user can fill out the sync report calmly
    if (!isPaused && countdown === null) {
      if (usesYouTubePlayback) {
        ytPlayerRef.current?.pause();
      } else {
        playerRef.current?.pause();
      }
      setIsPaused(true);
    }
    setReportModalOpen(true);
  }, [countdown, isPaused, usesYouTubePlayback]);

  const initMicAndEngine = useCallback(async () => {
    setMicError(null);
    setPlaybackError(null);
    finishedRef.current = false;
    setSnapshot(INITIAL_SNAPSHOT);
    setPeakScore(0);
    setUiAudioTime(0);

    scorerRef.current = new KaraokeScoringEngine(song.notes, semitoneShift, {
      scaleAware: song.source === 'online',
      baseKeyIndex: song.baseKeyIndex,
      mode: song.mode,
    });

    if (!usesYouTubePlayback) {
      if (!playerRef.current) {
        playerRef.current = new SongPlayer({
          song,
          semitoneShift,
          vocalGuide: vocalGuideOn,
          backingVolume: config.backingVolume,
          removeVocals: config.removeVocals,
        });
      } else {
        playerRef.current.stop();
      }
    }

    if (!detectorRef.current) {
      detectorRef.current = new MicrophonePitchDetector();
    }

    try {
      await detectorRef.current.start(config.micDeviceId);
      setMicReady(true);
      onMicApproved?.();
      inCountdownRef.current = initialCountdown > 0;
      setCountdown(initialCountdown);
    } catch (err) {
      setMicReady(false);
      setCountdown(null);
      setMicError(
        err instanceof Error
          ? err.message
          : 'Permita o acesso ao microfone no navegador para calcular sua nota de afinação.',
      );
    }
  }, [
    config.backingVolume,
    config.micDeviceId,
    config.removeVocals,
    semitoneShift,
    song,
    usesYouTubePlayback,
    vocalGuideOn,
  ]);

  const startPlaybackNow = useCallback(
    (fromSec = 0) => {
      inCountdownRef.current = false;
      playbackRequestedRef.current = true;
      setIsPaused(false);
      setNeedsTapToStart(false);

      if (usesYouTubePlayback) {
        if (ytReadyRef.current && ytPlayerRef.current) {
          ytPlayerRef.current.play(fromSec, config.backingVolume);
          if (ytPlayerRef.current.playing || ytPlayerRef.current.getPlayerState() === 1) {
            isPlayingRef.current = true;
            clearAutoplayWatchdog();
            setIsBuffering(false);
            setNeedsTapToStart(false);
          } else {
            scheduleAutoplayWatchdog(4200);
          }
        } else {
          setIsBuffering(true);
        }
        return;
      }

      const startLocal = async () => {
        if (!playerRef.current) return;
        if (song.source === 'online' && song.audioUrl) {
          setIsBuffering(true);
        }
        try {
          await playerRef.current.play(fromSec);
          isPlayingRef.current = true;
          clearAutoplayWatchdog();
          setIsBuffering(false);
          setNeedsTapToStart(false);
          const actualDur = playerRef.current.getActualDuration();
          if (actualDur) setUiDuration(actualDur);
        } catch {
          setIsBuffering(false);
          setNeedsTapToStart(true);
        }
      };
      void startLocal();
      scheduleAutoplayWatchdog(3500);
    },
    [
      clearAutoplayWatchdog,
      config.backingVolume,
      scheduleAutoplayWatchdog,
      song.audioUrl,
      song.source,
      usesYouTubePlayback,
    ],
  );

  const handleManualStartTap = useCallback(() => {
    unlockAudioContext();
    setTapAttempted(true);
    setNeedsTapToStart(false);
    startPlaybackNow(uiAudioTime > 0.5 ? uiAudioTime : 0);
  }, [startPlaybackNow, uiAudioTime]);

  const handleContinueWithoutMic = useCallback(() => {
    unlockAudioContext();
    setMicError(null);
    setAllowNoMic(true);
    setCountdown(null);
    startPlaybackNow(0);
  }, [startPlaybackNow]);

  useEffect(() => {
    void initMicAndEngine();
    return () => {
      clearAutoplayWatchdog();
      playerRef.current?.dispose();
      playerRef.current = null;
      ytPlayerRef.current?.destroy();
      ytPlayerRef.current = null;
      detectorRef.current?.stop();
      detectorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount YouTube official studio playback whenever activePlayback changes
  useEffect(() => {
    if (!usesYouTubePlayback || !activePlayback || !ytContainerRef.current) return;

    let cancelled = false;
    ytReadyRef.current = false;
    isPlayingRef.current = false;
    setIsBuffering(true);
    setPlaybackError(null);
    setNeedsTapToStart(false);
    setTapAttempted(false);
    setUiDuration(activePlayback.seconds || song.duration);

    const yt = new StudioYouTubePlayer({
      onStateChange: (state) => {
        if (cancelled) return;
        // During 3-2-1 countdown, YouTube is silently pre-buffering/warming up; do not start UI clock yet!
        if (inCountdownRef.current) return;
        if (state === 'playing') {
          isPlayingRef.current = true;
          clearAutoplayWatchdog();
          setIsBuffering(false);
          setIsPaused(false);
          setNeedsTapToStart(false);
          setTapAttempted(false);
        } else if (state === 'buffering') {
          setIsBuffering(true);
        } else if (state === 'paused') {
          isPlayingRef.current = false;
          setIsPaused(true);
        } else if (state === 'ended') {
          isPlayingRef.current = false;
          finishSession();
        }
      },
      onError: () => {
        if (cancelled) return;
        isPlayingRef.current = false;
        // Automatically switch to the next studio playback if a video blocks embedding!
        if (playbackIdx + 1 < playbackList.length) {
          setPlaybackIdx((i) => i + 1);
        } else {
          setIsBuffering(false);
          setPlaybackError(
            'Este playback não permitiu reprodução embutida. Clique em "Trocar Playback" ou escolha outro na lista.',
          );
        }
      },
    });

    ytPlayerRef.current?.destroy();
    ytPlayerRef.current = yt;

    // Warm-start YouTube immediately with autoplay: true (muted during 3-2-1 countdown)
    // so mobile browsers unlock and buffer the playback right inside the user's tap!
    void yt
      .mount(ytContainerRef.current, activePlayback.videoId, config.backingVolume, {
        autoplay: true,
        startMuted: inCountdownRef.current,
      })
      .then(() => {
        if (cancelled) return;
        ytReadyRef.current = true;
        setIsBuffering(false);
        if (playbackRequestedRef.current && !inCountdownRef.current) {
          yt.play(0, config.backingVolume);
          scheduleAutoplayWatchdog(4200);
        }
      })
      .catch(() => {
        if (cancelled) return;
        ytReadyRef.current = false;
        if (playbackIdx + 1 < playbackList.length) {
          setPlaybackIdx((i) => i + 1);
        } else {
          setIsBuffering(false);
          setPlaybackError('Não foi possível carregar o playback de estúdio.');
        }
      });

    return () => {
      cancelled = true;
      ytReadyRef.current = false;
      isPlayingRef.current = false;
      clearAutoplayWatchdog();
      yt.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlayback?.videoId]);

  // 3-2-1 countdown timer
  useEffect(() => {
    if (countdown === null || (!micReady && !allowNoMic)) return;
    if (countdown <= 0) {
      setCountdown(null);
      startPlaybackNow(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((c) => (c !== null ? c - 1 : null));
    }, 750);
    return () => window.clearTimeout(timer);
  }, [allowNoMic, countdown, micReady, startPlaybackNow]);

  // Main real-time sampling & scoring loop
  useEffect(() => {
    let rafId = 0;
    let lastEvalTs = 0;
    let lastUiTs = 0;

    const tick = (ts: number) => {
      const detector = detectorRef.current;
      const scorer = scorerRef.current;

      const playingNow =
        !inCountdownRef.current &&
        (usesYouTubePlayback
          ? Boolean(ytPlayerRef.current?.playing && !ytPlayerRef.current?.buffering)
          : Boolean(playerRef.current?.playing && !playerRef.current?.buffering));

      if (playingNow) {
        const audioTime = usesYouTubePlayback
          ? (ytPlayerRef.current?.getCurrentTime() ?? 0)
          : (playerRef.current?.getCurrentTime() ?? 0);

        const effectiveDuration = usesYouTubePlayback
          ? (ytPlayerRef.current?.getDuration() ?? activePlayback?.seconds ?? song.duration)
          : (playerRef.current?.getActualDuration() ?? song.duration);

        const syncedLyricTime = audioTime - lyricDelayRef.current;

        if (!usesYouTubePlayback && audioTime >= effectiveDuration - 0.05) {
          finishSession();
          return;
        }

        if (detector && detector.active && scorer && ts - lastEvalTs >= 32) {
          lastEvalTs = ts;
          const reading = detector.sample();
          scorer.evaluate(syncedLyricTime, reading);

          if (ts - lastUiTs >= 75) {
            lastUiTs = ts;
            const snap = scorer.getSnapshot(false);
            setUiAudioTime(audioTime);
            setUiDuration(effectiveDuration);
            setMicVolume(reading.volume);
            setDetectedNote(reading.midi !== null ? midiToNoteName(reading.midi) : null);
            setSnapshot(snap);
            setPeakScore((prev) => (snap.score > prev ? snap.score : prev));
          }
        } else if (ts - lastUiTs >= 75) {
          // Keep lyrics and progress bar smoothly synced even without mic active
          lastUiTs = ts;
          setUiAudioTime(audioTime);
          setUiDuration(effectiveDuration);
        }
      } else if (detector && detector.active && ts - lastUiTs >= 100) {
        lastUiTs = ts;
        const reading = detector.sample();
        setMicVolume(reading.volume);
        setDetectedNote(reading.midi !== null ? midiToNoteName(reading.midi) : null);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activePlayback?.seconds, finishSession, song.duration, usesYouTubePlayback]);

  const handleTogglePause = () => {
    if (countdown !== null || isBuffering) return;
    unlockAudioContext();
    if (usesYouTubePlayback) {
      if (isPaused || needsTapToStart) {
        setNeedsTapToStart(false);
        ytPlayerRef.current?.play();
        setIsPaused(false);
      } else {
        ytPlayerRef.current?.pause();
        setIsPaused(true);
      }
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (isPaused || needsTapToStart) {
      setNeedsTapToStart(false);
      void player.play();
      setIsPaused(false);
    } else {
      player.pause();
      setIsPaused(true);
    }
  };

  const handleRestart = () => {
    unlockAudioContext();
    clearAutoplayWatchdog();
    playbackRequestedRef.current = false;
    isPlayingRef.current = false;
    inCountdownRef.current = initialCountdown > 0;
    playerRef.current?.stop();
    ytPlayerRef.current?.pause();
    scorerRef.current?.reset();
    setSnapshot(INITIAL_SNAPSHOT);
    setPeakScore(0);
    setUiAudioTime(0);
    setIsPaused(false);
    setIsBuffering(false);
    setNeedsTapToStart(false);
    setTapAttempted(false);
    setCountdown(initialCountdown);
  };

  const handleToggleVocalGuide = () => {
    const next = !vocalGuideOn;
    setVocalGuideOn(next);
    playerRef.current?.setVocalGuide(next);
  };

  const uiLyricTime = uiAudioTime - lyricDelaySec;

  const { activeLine, nextLine, secondsUntilNext } = useMemo(() => {
    // Pick the LATEST chronological line whose start <= uiLyricTime + 0.06
    // so rapid consecutive verses NEVER stick on an earlier overlapping line!
    let activeIdx = -1;
    for (let i = 0; i < song.lyrics.length; i++) {
      const line = song.lyrics[i];
      if (line.start > uiLyricTime + 0.06) break;
      if (uiLyricTime <= line.end + 0.14) {
        activeIdx = i;
      }
    }
    if (activeIdx !== -1) {
      return {
        activeLine: song.lyrics[activeIdx],
        nextLine: song.lyrics[activeIdx + 1] ?? null,
        secondsUntilNext: null,
      };
    }
    const upcomingIdx = song.lyrics.findIndex((l) => l.start > uiLyricTime);
    if (upcomingIdx !== -1) {
      const sec = Math.max(0, Math.ceil(song.lyrics[upcomingIdx].start - uiLyricTime));
      return {
        activeLine: null,
        nextLine: song.lyrics[upcomingIdx],
        secondsUntilNext: sec,
      };
    }
    return { activeLine: null, nextLine: null, secondsUntilNext: null };
  }, [song.lyrics, uiLyricTime]);

  const tuningBadge = useMemo(() => {
    if (snapshot.activeTargetMidi === null) {
      return { text: detectedNote ? `Voz: ${detectedNote}` : 'Introdução / Pausa', cls: 'neutral' };
    }
    if (snapshot.lastQuality === 'perfect') {
      return { text: 'Afinado! ✓', cls: 'perfect' };
    }
    if (snapshot.lastQuality === 'good') {
      return { text: 'Muito bom!', cls: 'good' };
    }
    if (snapshot.lastCentsError !== null) {
      if (snapshot.lastCentsError < -90) {
        return { text: '↑ Suba um pouco', cls: 'almost' };
      }
      if (snapshot.lastCentsError > 90) {
        return { text: '↓ Desça um pouco', cls: 'almost' };
      }
    }
    return { text: 'Cante no microfone', cls: 'off' };
  }, [detectedNote, snapshot.activeTargetMidi, snapshot.lastCentsError, snapshot.lastQuality]);

  const progressPct = Math.min(100, (uiAudioTime / Math.max(1, uiDuration)) * 100);
  const keyBadge = `${formatKeyShort(song.baseKeyIndex + semitoneShift, song.mode)} (${formatSemitoneShift(semitoneShift)})`;

  return (
    <div className="stage-page">
      {/* Top HUD */}
      <div className="stage-hud">
        <div className="stage-hud-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onExit}>
            <ArrowLeft size={16} />
            <span className="hide-mobile">Galeria</span>
          </button>
          <div className="stage-song-meta">
            <h2 className="stage-song-title">{song.title}</h2>
            <div className="stage-song-sub">
              <span>{song.artist}</span>
              <span className="stage-key-pill">
                {usesYouTubePlayback ? 'Playback Estúdio' : `Tom ${keyBadge}`}
              </span>
            </div>
          </div>
        </div>

        <div className="stage-hud-center">
          <div className={`tuning-pill tuning-${tuningBadge.cls}`}>
            <span>{tuningBadge.text}</span>
            {snapshot.activeTargetMidi !== null && (
              <span className="tuning-target">
                Nota: {midiToNoteName(snapshot.activeTargetMidi)}
              </span>
            )}
          </div>
        </div>

        <div className="stage-hud-right">
          {snapshot.combo >= 8 && (
            <div className="combo-pill">
              <Flame size={15} />
              <span>{snapshot.combo}x</span>
            </div>
          )}
          <div className="live-score-box">
            <span className="live-score-label">NOTA</span>
            <span className="live-score-value">{snapshot.score}</span>
            <span className="live-score-max">/100</span>
          </div>
        </div>
      </div>

      {/* CENTER HERO STAGE: Giant Centered Karaoke Lyrics (ZERO overlapping elements!) */}
      <div className="stage-lyrics-hero-area">
        <div className="hero-stage-glow" aria-hidden="true" />

        {/* Only render centered lyrics when no blocking overlay (countdown / pause / error) is active */}
        {countdown === null &&
          !isBuffering &&
          !isPaused &&
          !needsTapToStart &&
          !micError &&
          !playbackError &&
          !versePickerOpen && (
          <div className="stage-lyrics-centered">
            <div className="lyric-active lyric-active-hero">
              {activeLine ? (
                (() => {
                  const words = activeLine.text.split(/\s+/).filter(Boolean);
                  const dur = Math.max(0.25, activeLine.end - activeLine.start);
                  const prog = Math.max(0, Math.min(1, (uiLyricTime - activeLine.start) / dur));
                  const activeWordCount = Math.ceil(prog * words.length);
                  return (
                    <span className="lyric-sweep-line">
                      {words.map((w, idx) => (
                        <span
                          key={idx}
                          className={idx < activeWordCount ? 'lyric-word-lit' : 'lyric-word-dim'}
                        >
                          {w}{' '}
                        </span>
                      ))}
                    </span>
                  );
                })()
              ) : nextLine && secondsUntilNext !== null ? (
                secondsUntilNext > 0 ? (
                  `♪ Introdução — entra em ${secondsUntilNext}s ♪`
                ) : (
                  '♪ Prepare-se para entrar... ♪'
                )
              ) : (
                '♪ Cante acompanhando o playback de estúdio ♪'
              )}
            </div>
            <div className="lyric-next lyric-next-hero">
              {nextLine ? `A seguir: ${nextLine.text}` : ''}
            </div>
          </div>
        )}

        {countdown !== null && (micReady || allowNoMic) && (
          <div className="stage-overlay">
            <div className="countdown-ring">
              <span className="countdown-number">{countdown > 0 ? countdown : '🎤'}</span>
              <span className="countdown-label">Os 5 jurados estão prontos!</span>
            </div>
          </div>
        )}

        {needsTapToStart && countdown === null && !playbackError && !micError && (
          <div className="stage-overlay">
            <div className="pause-card tap-to-play-card">
              <h3>Liberar Áudio no Dispositivo</h3>
              <p className="buffering-hint">
                {tapAttempted && usesYouTubePlayback
                  ? 'No celular, toque diretamente no botão ▶ vermelho do mini player abaixo para iniciar o som.'
                  : 'O navegador bloqueou o início automático do som. Toque no botão abaixo para começar!'}
              </p>
              <div className="pause-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={handleManualStartTap}
                >
                  <Play size={18} />
                  <span>Tocar Música Agora</span>
                </button>
                {usesYouTubePlayback && playbackList.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSwitchPlayback}
                  >
                    <RefreshCw size={15} />
                    <span>Trocar Playback</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {isBuffering && countdown === null && !playbackError && !needsTapToStart && (
          <div className="stage-overlay">
            <div className="pause-card">
              <Loader2 size={32} className="spin" />
              <h3>Carregando playback de estúdio...</h3>
              <p className="buffering-hint">
                Preparando o áudio sincronizado. Se demorar no celular, toque no botão abaixo.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleManualStartTap}
              >
                <Play size={15} />
                <span>Tocar Agora</span>
              </button>
            </div>
          </div>
        )}

        {playbackError && (
          <div className="stage-overlay">
            <div className="mic-error-card">
              <AlertTriangle size={34} />
              <h3>Playback indisponível</h3>
              <p>{playbackError}</p>
              <div className="pause-actions">
                {playbackList.length > 1 && (
                  <button type="button" className="btn btn-primary" onClick={handleSwitchPlayback}>
                    <RefreshCw size={16} />
                    <span>Testar outro playback</span>
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={onExit}>
                  Voltar
                </button>
              </div>
            </div>
          </div>
        )}

        {isPaused && countdown === null && !isBuffering && !playbackError && !needsTapToStart && (
          <div className="stage-overlay">
            <div className="pause-card">
              <h3>Música Pausada</h3>
              <div className="pause-actions">
                <button type="button" className="btn btn-primary" onClick={handleTogglePause}>
                  <Play size={17} />
                  <span>Continuar</span>
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleRestart}>
                  <RotateCcw size={17} />
                  <span>Recomeçar</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {versePickerOpen && song.lyrics.length > 0 && (
          <div className="stage-overlay verse-picker-overlay">
            <div className="verse-picker-card">
              <div className="verse-picker-header">
                <div>
                  <h3>Sincronizar no Verso Atual</h3>
                  <p>Clique no verso que você está ouvindo agora na música para alinhar instantaneamente:</p>
                </div>
                <button
                  type="button"
                  className="icon-close-btn"
                  onClick={() => setVersePickerOpen(false)}
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="verse-picker-list">
                {song.lyrics.map((line, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className={`verse-picker-item ${activeLine === line ? 'is-current' : ''}`}
                    onClick={() => handleSnapToLine(line.start)}
                  >
                    <span className="lyrics-time">{formatDuration(line.start)}</span>
                    <span className="verse-picker-text">{line.text}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {micError && (
          <div className="stage-overlay">
            <div className="mic-error-card">
              <AlertTriangle size={34} />
              <h3>Microfone indisponível</h3>
              <p>{micError}</p>
              <div className="pause-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void initMicAndEngine()}
                >
                  <Mic size={16} />
                  <span>Tentar novamente</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleContinueWithoutMic}
                >
                  <Play size={16} />
                  <span>Cantar sem microfone</span>
                </button>
                <button type="button" className="btn btn-ghost" onClick={onExit}>
                  Voltar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* LOWER STAGE: Compact 5 The Voice Judges Turning & Dancing Below the Lyrics! */}
      <div className="stage-judges-bottom-dock">
        <TheVoiceStage
          score={snapshot.score}
          peakScore={peakScore}
          micVolume={micVolume}
          quality={snapshot.lastQuality}
          isPlaying={!isPaused && countdown === null && !isBuffering}
          compact
        />
      </div>

      {/* Bottom Transport, Embedded Studio Mini-Player, Sync Bar & Mic Meter */}
      <div className="stage-footer">
        <div className="stage-player-strip">
          {usesYouTubePlayback && (
            <div className={`embedded-studio-player ${needsTapToStart ? 'needs-tap-highlight' : ''}`}>
              <div className="embedded-studio-thumb" ref={ytContainerRef} />
              <div className="embedded-studio-info">
                <span className="embedded-studio-label">Playback de Estúdio</span>
                <span className="embedded-studio-title" title={activePlayback?.title}>
                  {activePlayback?.title}
                </span>
              </div>
              {playbackList.length > 1 && (
                <button
                  type="button"
                  className="sync-btn"
                  onClick={handleSwitchPlayback}
                  title="Trocar versão do playback de estúdio"
                >
                  <RefreshCw size={12} />
                  <span>
                    {playbackIdx + 1}/{playbackList.length}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="stage-progress-row">
            <span className="mono-time">{formatDuration(uiAudioTime)}</span>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="mono-time">{formatDuration(uiDuration)}</span>
          </div>
        </div>

        <div className="stage-sync-row">
          <span className="sync-label">Sincronia da letra:</span>
          <div className="sync-controls">
            <button
              type="button"
              className="sync-btn"
              onClick={() => updateLyricDelay(lyricDelaySec - 2)}
            >
              -2s
            </button>
            <button
              type="button"
              className="sync-btn"
              onClick={() => updateLyricDelay(lyricDelaySec - 0.5)}
            >
              <Rewind size={13} />
              <span>-0.5s</span>
            </button>

            <button
              type="button"
              className="sync-btn sync-btn-snap"
              title="Clique quando a 1ª voz começar após a introdução"
              onClick={handleSnapLyricsNow}
            >
              <Crosshair size={13} />
              <span>1º Verso agora</span>
            </button>

            {song.lyrics.length > 1 && (
              <button
                type="button"
                className="sync-btn sync-btn-verse"
                onClick={() => setVersePickerOpen((v) => !v)}
              >
                <ListMusic size={13} />
                <span>Escolher verso</span>
              </button>
            )}

            <button
              type="button"
              className="sync-btn"
              onClick={() => updateLyricDelay(lyricDelaySec + 0.5)}
            >
              <span>+0.5s</span>
              <FastForward size={13} />
            </button>
            <button
              type="button"
              className="sync-btn"
              onClick={() => updateLyricDelay(lyricDelaySec + 2)}
            >
              +2s
            </button>

            {lyricDelaySec !== 0 && (
              <button
                type="button"
                className="sync-btn sync-btn-reset"
                onClick={() => updateLyricDelay(0)}
              >
                {lyricDelaySec > 0 ? `+${lyricDelaySec.toFixed(1)}s` : `${lyricDelaySec.toFixed(1)}s`} ✕
              </button>
            )}

            <button
              type="button"
              className="sync-btn sync-btn-alert"
              onClick={handleOpenSyncReport}
              title="Informar que esta música está fora de sincronia ou com letra fora de ordem"
            >
              <AlertTriangle size={13} />
              <span>Alertar</span>
            </button>
          </div>
        </div>

        <div className="stage-controls-row">
          <div className="stage-mic-status">
            <Mic size={15} className={micReady ? 'mic-icon-on' : 'mic-icon-off'} />
            <div className="mini-mic-bar">
              <div
                className="mini-mic-fill"
                style={{ width: `${Math.min(100, Math.round(micVolume * 100))}%` }}
              />
            </div>
            <span className="mono-note">{detectedNote ?? '--'}</span>
          </div>

          <div className="stage-transport-btns">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTogglePause}
              disabled={countdown !== null || isBuffering || (!micReady && !allowNoMic)}
            >
              {isPaused || needsTapToStart ? <Play size={16} /> : <Pause size={16} />}
              <span>{isPaused || needsTapToStart ? 'Tocar' : 'Pausar'}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleRestart}
              disabled={!micReady && !allowNoMic}
            >
              <RotateCcw size={16} />
              <span className="hide-mobile">Reiniciar</span>
            </button>

            {song.source === 'demo' && (
              <button
                type="button"
                className={`btn btn-sm ${vocalGuideOn ? 'btn-secondary' : 'btn-ghost'}`}
                onClick={handleToggleVocalGuide}
              >
                {vocalGuideOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
                <span className="hide-mobile">Guia Vocal</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={finishSession}
              disabled={!micReady && !allowNoMic}
            >
              <Flag size={15} />
              <span>Ver Nota</span>
            </button>
          </div>
        </div>
      </div>

      {reportModalOpen && (
        <SyncReportModal
          song={song}
          activePlayback={activePlayback}
          currentLyricDelaySec={lyricDelaySec}
          currentPlaybackSec={uiAudioTime}
          onClose={() => setReportModalOpen(false)}
        />
      )}
    </div>
  );
}
