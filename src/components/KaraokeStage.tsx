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
} from 'lucide-react';
import {
  PitchQuality,
  ScoreSnapshot,
  SessionConfig,
  SongResult,
  VoiceTrailPoint,
} from '../types/karaoke';
import { MicrophonePitchDetector } from '../audio/pitchDetector';
import { KaraokeScoringEngine } from '../audio/scoringEngine';
import { SongPlayer } from '../audio/songPlayer';
import {
  alignMidiToReference,
  formatDuration,
  formatKeyShort,
  formatSemitoneShift,
  midiToNoteName,
} from '../utils/musicTheory';
import { PitchCanvas } from './PitchCanvas';

interface KaraokeStageProps {
  config: SessionConfig;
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

export function KaraokeStage({ config, onExit, onFinish }: KaraokeStageProps) {
  const { song, semitoneShift } = config;

  const [countdown, setCountdown] = useState<number | null>(3);
  const [isPaused, setIsPaused] = useState(false);
  const [vocalGuideOn, setVocalGuideOn] = useState(config.vocalGuide);
  const [micReady, setMicReady] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const [uiTime, setUiTime] = useState(0);
  const [micVolume, setMicVolume] = useState(0);
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ScoreSnapshot>(INITIAL_SNAPSHOT);

  // High-frequency refs shared with 60fps PitchCanvas
  const songTimeRef = useRef(0);
  const voiceTrailRef = useRef<VoiceTrailPoint[]>([]);
  const liveVoiceMidiRef = useRef<number | null>(null);
  const liveQualityRef = useRef<PitchQuality>('silent');
  const activeTargetMidiRef = useRef<number | null>(null);
  const noteHitProgressRef = useRef<Map<number, number>>(new Map());

  const detectorRef = useRef<MicrophonePitchDetector | null>(null);
  const playerRef = useRef<SongPlayer | null>(null);
  const scorerRef = useRef<KaraokeScoringEngine | null>(null);
  const finishedRef = useRef(false);

  const midReferenceMidi = useMemo(() => {
    if (song.notes.length === 0) return 60 + semitoneShift;
    let sum = 0;
    for (const n of song.notes) sum += n.midi + semitoneShift;
    return sum / song.notes.length;
  }, [song.notes, semitoneShift]);

  const finishSession = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    playerRef.current?.stop();
    detectorRef.current?.stop();

    const finalSnap = scorerRef.current?.getSnapshot() ?? INITIAL_SNAPSHOT;
    onFinish({
      song,
      semitoneShift,
      snapshot: finalSnap,
      completedAt: Date.now(),
    });
  }, [onFinish, semitoneShift, song]);

  const initAudioAndStart = useCallback(async () => {
    setMicError(null);
    finishedRef.current = false;
    songTimeRef.current = 0;
    voiceTrailRef.current = [];
    noteHitProgressRef.current.clear();
    setSnapshot(INITIAL_SNAPSHOT);
    setUiTime(0);

    scorerRef.current = new KaraokeScoringEngine(song.notes, semitoneShift);

    if (!playerRef.current) {
      playerRef.current = new SongPlayer({
        song,
        semitoneShift,
        vocalGuide: vocalGuideOn,
        backingVolume: config.backingVolume,
      });
    } else {
      playerRef.current.stop();
    }

    if (!detectorRef.current) {
      detectorRef.current = new MicrophonePitchDetector();
    }

    try {
      await detectorRef.current.start(config.micDeviceId);
      setMicReady(true);
      setCountdown(3);
    } catch (err) {
      setMicReady(false);
      setCountdown(null);
      setMicError(
        err instanceof Error
          ? err.message
          : 'Permita o acesso ao microfone no navegador para calcular sua nota de afinação.',
      );
    }
  }, [config.backingVolume, config.micDeviceId, semitoneShift, song, vocalGuideOn]);

  // Mount & cleanup
  useEffect(() => {
    void initAudioAndStart();
    return () => {
      playerRef.current?.dispose();
      playerRef.current = null;
      detectorRef.current?.stop();
      detectorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 3-2-1 countdown timer
  useEffect(() => {
    if (countdown === null || !micReady) return;
    if (countdown <= 0) {
      setCountdown(null);
      setIsPaused(false);
      void playerRef.current?.play(0);
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((c) => (c !== null ? c - 1 : null));
    }, 800);
    return () => window.clearTimeout(timer);
  }, [countdown, micReady]);

  // Main real-time sampling & scoring loop (~30Hz evaluation, React HUD throttled ~12Hz)
  useEffect(() => {
    let rafId = 0;
    let lastEvalTs = 0;
    let lastUiTs = 0;

    const tick = (ts: number) => {
      const player = playerRef.current;
      const detector = detectorRef.current;
      const scorer = scorerRef.current;

      if (player && player.playing) {
        const currentTime = player.getCurrentTime();
        songTimeRef.current = currentTime;

        if (currentTime >= song.duration) {
          finishSession();
          return;
        }

        if (detector && detector.active && scorer && ts - lastEvalTs >= 32) {
          lastEvalTs = ts;
          const reading = detector.sample();
          const evalResult = scorer.evaluate(currentTime, reading);

          liveVoiceMidiRef.current = reading.midi;
          liveQualityRef.current = evalResult.quality;
          activeTargetMidiRef.current = evalResult.targetMidi;

          if (reading.midi !== null) {
            const ref = evalResult.targetMidi ?? midReferenceMidi;
            const alignedMidi = alignMidiToReference(reading.midi, ref);
            voiceTrailRef.current.push({
              time: currentTime,
              midi: alignedMidi,
              quality: evalResult.quality,
            });
            // Prune trail older than 2.4s
            const cutoff = currentTime - 2.4;
            while (
              voiceTrailRef.current.length > 0 &&
              voiceTrailRef.current[0].time < cutoff
            ) {
              voiceTrailRef.current.shift();
            }
          }

          // Update hit progress fill for active note bar
          if (evalResult.quality === 'perfect' || evalResult.quality === 'good') {
            for (let i = 0; i < song.notes.length; i++) {
              const n = song.notes[i];
              if (currentTime >= n.start && currentTime <= n.start + n.duration) {
                const prev = noteHitProgressRef.current.get(i) ?? 0;
                const step = evalResult.quality === 'perfect' ? 0.14 : 0.09;
                noteHitProgressRef.current.set(i, Math.min(1, prev + step));
                break;
              }
            }
          }

          if (ts - lastUiTs >= 80) {
            lastUiTs = ts;
            setUiTime(currentTime);
            setMicVolume(reading.volume);
            setDetectedNote(reading.midi !== null ? midiToNoteName(reading.midi) : null);
            setSnapshot(scorer.getSnapshot());
          }
        }
      } else if (detector && detector.active && ts - lastUiTs >= 100) {
        // Keep mic meter responsive during countdown or pause
        lastUiTs = ts;
        const reading = detector.sample();
        liveVoiceMidiRef.current = reading.midi;
        setMicVolume(reading.volume);
        setDetectedNote(reading.midi !== null ? midiToNoteName(reading.midi) : null);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [finishSession, midReferenceMidi, song.duration, song.notes]);

  const handleTogglePause = () => {
    const player = playerRef.current;
    if (!player || countdown !== null) return;
    if (isPaused) {
      void player.play();
      setIsPaused(false);
    } else {
      player.pause();
      setIsPaused(true);
    }
  };

  const handleRestart = () => {
    playerRef.current?.stop();
    scorerRef.current?.reset();
    songTimeRef.current = 0;
    voiceTrailRef.current = [];
    noteHitProgressRef.current.clear();
    setSnapshot(INITIAL_SNAPSHOT);
    setUiTime(0);
    setIsPaused(false);
    setCountdown(3);
  };

  const handleToggleVocalGuide = () => {
    const next = !vocalGuideOn;
    setVocalGuideOn(next);
    playerRef.current?.setVocalGuide(next);
  };

  // Current & upcoming lyric lines
  const { activeLine, nextLine } = useMemo(() => {
    let activeIdx = -1;
    for (let i = 0; i < song.lyrics.length; i++) {
      if (uiTime >= song.lyrics[i].start - 0.15 && uiTime <= song.lyrics[i].end + 0.15) {
        activeIdx = i;
        break;
      }
    }
    if (activeIdx !== -1) {
      return {
        activeLine: song.lyrics[activeIdx],
        nextLine: song.lyrics[activeIdx + 1] ?? null,
      };
    }
    const upcomingIdx = song.lyrics.findIndex((l) => l.start > uiTime);
    if (upcomingIdx !== -1) {
      return {
        activeLine: null,
        nextLine: song.lyrics[upcomingIdx],
      };
    }
    return { activeLine: null, nextLine: null };
  }, [song.lyrics, uiTime]);

  // Tuning hint label
  const tuningBadge = useMemo(() => {
    if (snapshot.activeTargetMidi === null) {
      return { text: detectedNote ? `Voz: ${detectedNote}` : 'Prepare-se...', cls: 'neutral' };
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

  const progressPct = Math.min(100, (uiTime / Math.max(1, song.duration)) * 100);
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
              <span className="stage-key-pill">Tom {keyBadge}</span>
            </div>
          </div>
        </div>

        <div className="stage-hud-center">
          <div className={`tuning-pill tuning-${tuningBadge.cls}`}>
            <span>{tuningBadge.text}</span>
            {snapshot.activeTargetMidi !== null && (
              <span className="tuning-target">
                Alvo: {midiToNoteName(snapshot.activeTargetMidi)}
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

      {/* Main SingStar Pitch Highway */}
      <div className="stage-canvas-area">
        <PitchCanvas
          notes={song.notes}
          semitoneShift={semitoneShift}
          songTimeRef={songTimeRef}
          voiceTrailRef={voiceTrailRef}
          liveVoiceMidiRef={liveVoiceMidiRef}
          liveQualityRef={liveQualityRef}
          activeTargetMidiRef={activeTargetMidiRef}
          noteHitProgressRef={noteHitProgressRef}
        />

        {countdown !== null && micReady && (
          <div className="stage-overlay">
            <div className="countdown-ring">
              <span className="countdown-number">{countdown > 0 ? countdown : '🎤'}</span>
              <span className="countdown-label">Prepare a voz!</span>
            </div>
          </div>
        )}

        {isPaused && countdown === null && (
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
                  onClick={() => void initAudioAndStart()}
                >
                  <Mic size={16} />
                  <span>Tentar novamente</span>
                </button>
                <button type="button" className="btn btn-ghost" onClick={onExit}>
                  Voltar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Synchronized Lyrics Display */}
      <div className="stage-lyrics-panel">
        <div className="lyric-active">
          {activeLine ? activeLine.text : nextLine ? '♪ Instrumental / Entrada ♪' : '♪ Finalizando... ♪'}
        </div>
        <div className="lyric-next">
          {nextLine ? `A seguir: ${nextLine.text}` : ''}
        </div>
      </div>

      {/* Bottom Transport & Mic Meter Bar */}
      <div className="stage-footer">
        <div className="stage-progress-row">
          <span className="mono-time">{formatDuration(uiTime)}</span>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <span className="mono-time">{formatDuration(song.duration)}</span>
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
              disabled={countdown !== null || !micReady}
            >
              {isPaused ? <Play size={16} /> : <Pause size={16} />}
              <span>{isPaused ? 'Retomar' : 'Pausar'}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleRestart}
              disabled={!micReady}
            >
              <RotateCcw size={16} />
              <span className="hide-mobile">Reiniciar</span>
            </button>

            {(song.source === 'demo' || song.onlineAudioMode === 'synth') && (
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
              disabled={!micReady}
            >
              <Flag size={15} />
              <span>Ver Nota</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
