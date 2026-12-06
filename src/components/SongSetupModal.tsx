import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Play,
  Volume2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Music,
  FileText,
  Headphones,
  Clock,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import { PlaybackDefaults, SessionConfig, Song, SyncConfidence } from '../types/karaoke';
import {
  formatDuration,
  formatKeyName,
  formatSemitoneShift,
  midiToNoteName,
  previewKeyTone,
  unlockAudioContext,
} from '../utils/musicTheory';
import { MicrophonePitchDetector } from '../audio/pitchDetector';
import { rebuildSongForPlayback } from '../services/musicDatabase';
import { SyncReportModal } from './SyncReportModal';

interface SongSetupModalProps {
  song: Song;
  initialShift?: number;
  selectedMicDeviceId?: string;
  playbackDefaults?: PlaybackDefaults;
  lyricDelaySec?: number;
  onChangeLyricDelay?: (delaySec: number) => void;
  onOpenFullMicTest: () => void;
  onClose: () => void;
  onStart: (config: SessionConfig) => void;
}

export function SongSetupModal({
  song,
  initialShift,
  selectedMicDeviceId,
  playbackDefaults,
  lyricDelaySec = 0,
  onChangeLyricDelay,
  onOpenFullMicTest,
  onClose,
  onStart,
}: SongSetupModalProps) {
  const hasSynthGuide = song.source === 'demo';
  const isStudioYoutube = Boolean(song.youtubeVideoId);
  const [semitoneShift, setSemitoneShift] = useState(
    initialShift ?? playbackDefaults?.defaultSemitoneShift ?? 0,
  );
  const [vocalGuide, setVocalGuide] = useState(
    hasSynthGuide ? (playbackDefaults?.defaultVocalGuide ?? true) : false,
  );
  const [backingVolume, setBackingVolume] = useState(
    playbackDefaults?.defaultBackingVolume ?? 0.8,
  );
  const [removeVocals, setRemoveVocals] = useState(
    song.source === 'imported' ? (playbackDefaults?.defaultRemoveVocals ?? false) : false,
  );
  const [selectedVideoId, setSelectedVideoId] = useState<string | undefined>(song.youtubeVideoId);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const selectedPlaybackCandidate = useMemo(() => {
    if (!selectedVideoId || !song.playbackCandidates) return null;
    return song.playbackCandidates.find((c) => c.videoId === selectedVideoId) ?? null;
  }, [selectedVideoId, song.playbackCandidates]);

  // Automatically re-pair lyrics & melody when the user selects a different playback version
  const effectiveSong = useMemo(() => {
    if (!selectedPlaybackCandidate || selectedVideoId === song.youtubeVideoId) return song;
    return rebuildSongForPlayback(song, selectedPlaybackCandidate);
  }, [selectedPlaybackCandidate, selectedVideoId, song]);

  const syncBadgeInfo = useMemo(() => {
    const conf: SyncConfidence | undefined = effectiveSong.syncConfidence;
    if (conf === 'verified') return { label: 'Sincronia Verificada ✓', cls: 'sync-badge-verified' };
    if (conf === 'high') return { label: 'Alta Sincronia', cls: 'sync-badge-high' };
    if (conf === 'medium') return { label: 'Sincronia Boa', cls: 'sync-badge-medium' };
    if (effectiveSong.source === 'online') return { label: 'Conferir Sincronia', cls: 'sync-badge-low' };
    return null;
  }, [effectiveSong.source, effectiveSong.syncConfidence]);

  // Quick microphone test state
  const [micTesting, setMicTesting] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micVolume, setMicVolume] = useState(0);
  const [micNoteLabel, setMicNoteLabel] = useState<string | null>(null);
  const [micHz, setMicHz] = useState<number | null>(null);

  const detectorRef = useRef<MicrophonePitchDetector | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopMicTest = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (detectorRef.current) {
      detectorRef.current.stop();
      detectorRef.current = null;
    }
    setMicTesting(false);
    setMicVolume(0);
    setMicNoteLabel(null);
    setMicHz(null);
  };

  useEffect(() => {
    return () => {
      stopMicTest();
    };
  }, []);

  const toggleMicTest = async () => {
    if (micTesting) {
      stopMicTest();
      return;
    }
    setMicError(null);
    const detector = new MicrophonePitchDetector();
    try {
      await detector.start(selectedMicDeviceId);
      detectorRef.current = detector;
      setMicTesting(true);

      const loop = () => {
        if (!detectorRef.current) return;
        const reading = detectorRef.current.sample();
        setMicVolume(reading.volume);
        if (reading.midi !== null && reading.frequency !== null) {
          setMicNoteLabel(midiToNoteName(reading.midi, true));
          setMicHz(Math.round(reading.frequency));
        } else {
          setMicNoteLabel(null);
          setMicHz(null);
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      setMicError(
        err instanceof Error
          ? err.message
          : 'Não foi possível acessar o microfone. Verifique as permissões do navegador.',
      );
      detector.stop();
    }
  };

  const handlePreviewTone = async () => {
    const baseMidi = 60 + song.baseKeyIndex;
    setPreviewPlaying(true);
    try {
      await previewKeyTone(baseMidi, song.mode, semitoneShift);
    } finally {
      window.setTimeout(() => setPreviewPlaying(false), 1100);
    }
  };

  const handleStart = () => {
    unlockAudioContext();
    stopMicTest();
    onStart({
      song: effectiveSong,
      semitoneShift,
      vocalGuide,
      backingVolume,
      micDeviceId: selectedMicDeviceId ?? playbackDefaults?.micDeviceId,
      selectedYoutubeVideoId: selectedVideoId,
      removeVocals,
      countdownSeconds: playbackDefaults?.countdownSeconds ?? 3,
    });
  };

  const transposedKeyLabel = formatKeyName(song.baseKeyIndex + semitoneShift, song.mode);
  const originalKeyLabel = formatKeyName(song.baseKeyIndex, song.mode);

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="modal-card modal-setup">
        <div
          className="modal-banner"
          style={{
            background: `linear-gradient(135deg, ${song.accentFrom}, ${song.accentTo})`,
          }}
        >
          <div>
            <span className="badge-glass">
              {song.source === 'imported' ? 'Faixa Importada' : song.genre} •{' '}
              {formatDuration(song.duration)}
            </span>
            <h2 id="setup-title" className="modal-title">
              {song.title}
            </h2>
            <p className="modal-subtitle">{song.artist}</p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body setup-grid">
          {/* Left column: Key selector + audio + mic test */}
          <div className="setup-column">
            <div className="setup-panel">
              <div className="panel-header">
                <span className="panel-title">
                  <Music size={17} />
                  Seletor de Tom (Transposição)
                </span>
                <button
                  type="button"
                  className={`btn btn-xs ${previewPlaying ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => void handlePreviewTone()}
                >
                  <Volume2 size={14} />
                  <span>{previewPlaying ? 'Tocando tom...' : 'Ouvir tom'}</span>
                </button>
              </div>

              <div className="key-display-box">
                <div className="key-main">{transposedKeyLabel}</div>
                <div className="key-sub">
                  {semitoneShift === 0
                    ? `Tom original da música`
                    : `Original: ${originalKeyLabel} • Ajuste: ${formatSemitoneShift(semitoneShift)}`}
                </div>
              </div>

              <div className="transpose-controls">
                <button
                  type="button"
                  className="transpose-step-btn"
                  disabled={semitoneShift <= -6}
                  onClick={() => setSemitoneShift((s) => Math.max(-6, s - 1))}
                  aria-label="Baixar 1 semitom"
                >
                  <Minus size={18} />
                </button>

                <div className="transpose-slider-wrap">
                  <input
                    type="range"
                    min={-6}
                    max={6}
                    step={1}
                    value={semitoneShift}
                    onChange={(e) => setSemitoneShift(Number(e.target.value))}
                    className="range-slider"
                    aria-label="Semitons de transposição"
                  />
                  <div className="transpose-ticks">
                    <span>-6</span>
                    <span>-3</span>
                    <span>0</span>
                    <span>+3</span>
                    <span>+6</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="transpose-step-btn"
                  disabled={semitoneShift >= 6}
                  onClick={() => setSemitoneShift((s) => Math.min(6, s + 1))}
                  aria-label="Subir 1 semitom"
                >
                  <Plus size={18} />
                </button>
              </div>

              <div className="transpose-presets">
                <button
                  type="button"
                  className={`preset-pill ${semitoneShift === -3 ? 'active' : ''}`}
                  onClick={() => setSemitoneShift(-3)}
                >
                  Grave (-3)
                </button>
                <button
                  type="button"
                  className={`preset-pill ${semitoneShift === 0 ? 'active' : ''}`}
                  onClick={() => setSemitoneShift(0)}
                >
                  Original (0)
                </button>
                <button
                  type="button"
                  className={`preset-pill ${semitoneShift === 3 ? 'active' : ''}`}
                  onClick={() => setSemitoneShift(3)}
                >
                  Agudo (+3)
                </button>
              </div>
            </div>

            <div className="setup-panel">
              <div className="panel-header">
                <span className="panel-title">
                  <Headphones size={17} />
                  {isStudioYoutube ? 'Playback de Estúdio & Microfone' : 'Acompanhamento & Microfone'}
                </span>
              </div>

              {isStudioYoutube && song.playbackCandidates && song.playbackCandidates.length > 0 && (
                <div className="playback-picker-box">
                  <span className="playback-picker-label">
                    Versão de Playback de Estúdio (escolha se quiser trocar):
                  </span>
                  <div className="playback-picker-list">
                    {song.playbackCandidates.map((cand) => (
                      <button
                        key={cand.videoId}
                        type="button"
                        className={`playback-cand-btn ${selectedVideoId === cand.videoId ? 'active' : ''}`}
                        onClick={() => setSelectedVideoId(cand.videoId)}
                      >
                        <strong className="playback-cand-title">{cand.title}</strong>
                        <span className="playback-cand-meta">
                          {cand.author} • {formatDuration(cand.seconds)}
                          {cand.isOfficial ? ' • Oficial' : ''}
                          {cand.isLive ? ' • Ao vivo' : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {song.source === 'imported' && (
                <label className="toggle-row">
                  <div>
                    <div className="toggle-label">Modo Playback (Remover voz do MP3)</div>
                    <div className="toggle-hint">Reduz a voz central em gravações estéreo de estúdio</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={removeVocals}
                    onChange={(e) => setRemoveVocals(e.target.checked)}
                    className="toggle-switch"
                  />
                </label>
              )}

              {hasSynthGuide && (
                <label className="toggle-row">
                  <div>
                    <div className="toggle-label">Guia vocal (melodia suave)</div>
                    <div className="toggle-hint">Ajuda a achar a entrada e a nota certa</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={vocalGuide}
                    onChange={(e) => setVocalGuide(e.target.checked)}
                    className="toggle-switch"
                  />
                </label>
              )}

              <div className="volume-row">
                <span>Volume da base ({Math.round(backingVolume * 100)}%)</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={backingVolume}
                  onChange={(e) => setBackingVolume(Number(e.target.value))}
                  className="range-slider"
                />
              </div>

              <div className="mic-test-box">
                <div className="mic-test-btns">
                  <button
                    type="button"
                    className={`btn btn-sm ${micTesting ? 'btn-danger' : 'btn-secondary'}`}
                    onClick={toggleMicTest}
                  >
                    {micTesting ? <MicOff size={15} /> : <Mic size={15} />}
                    <span>{micTesting ? 'Parar' : 'Teste rápido'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      stopMicTest();
                      onOpenFullMicTest();
                    }}
                  >
                    Teste completo (gravar/ouvir)
                  </button>
                </div>

                <div className="mic-test-readout">
                  {micTesting ? (
                    <>
                      <div className="mic-meter-track">
                        <div
                          className="mic-meter-fill"
                          style={{ width: `${Math.min(100, Math.round(micVolume * 100))}%` }}
                        />
                      </div>
                      <span className="mic-note-readout">
                        {micNoteLabel ? `${micNoteLabel} • ${micHz} Hz` : 'Cante ou diga "Aaaah"...'}
                      </span>
                    </>
                  ) : (
                    <span className="mic-hint-text">
                      Dica: use fones de ouvido se puder para pontuação ainda mais precisa.
                    </span>
                  )}
                </div>
              </div>

              {micError && <p className="error-text">{micError}</p>}
            </div>
          </div>

          {/* Right column: Lyrics preview */}
          <div className="setup-column">
            <div className="setup-panel lyrics-preview-panel">
              <div className="panel-header">
                <span className="panel-title">
                  <FileText size={17} />
                  Letra & Melodia ({effectiveSong.lyrics.length} versos)
                </span>
                <div className="panel-header-actions">
                  {syncBadgeInfo && (
                    <span className={`sync-conf-badge ${syncBadgeInfo.cls}`}>
                      <ShieldCheck size={12} />
                      <span>{syncBadgeInfo.label}</span>
                    </span>
                  )}
                  <button
                    type="button"
                    className="sync-btn sync-btn-alert"
                    onClick={() => setReportModalOpen(true)}
                    title="Avisar a equipe se a letra estiver fora de ordem ou fora de sincronia"
                  >
                    <AlertTriangle size={12} />
                    <span>Alertar</span>
                  </button>
                </div>
              </div>

              {effectiveSong.lyrics.length > 0 && onChangeLyricDelay && (
                <div className="intro-sync-editor">
                  <span className="intro-sync-title">
                    <Clock size={14} />
                    <span>1ª voz começa em:</span>
                  </span>
                  <div className="intro-sync-controls">
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={() => onChangeLyricDelay(Math.round((lyricDelaySec - 1) * 10) / 10)}
                    >
                      -1s
                    </button>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={300}
                      value={Math.max(0, Math.round((effectiveSong.lyrics[0].start + lyricDelaySec) * 10) / 10)}
                      onChange={(e) => {
                        const target = Number(e.target.value);
                        if (!Number.isNaN(target)) {
                          onChangeLyricDelay(Math.round((target - effectiveSong.lyrics[0].start) * 10) / 10);
                        }
                      }}
                      className="intro-sec-input"
                      aria-label="Segundo de início da primeira voz"
                    />
                    <span className="intro-unit">s</span>
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={() => onChangeLyricDelay(Math.round((lyricDelaySec + 1) * 10) / 10)}
                    >
                      +1s
                    </button>
                    {lyricDelaySec !== 0 && (
                      <button
                        type="button"
                        className="sync-btn sync-btn-reset"
                        onClick={() => onChangeLyricDelay(0)}
                        title="Voltar ao tempo original"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="lyrics-preview-list">
                {effectiveSong.lyrics.length > 0 ? (
                  effectiveSong.lyrics.map((line, idx) => (
                    <div key={idx} className="lyrics-preview-item">
                      <span className="lyrics-time">
                        {formatDuration(Math.max(0, line.start + lyricDelaySec))}
                      </span>
                      <span className="lyrics-text">{line.text}</span>
                    </div>
                  ))
                ) : (
                  <p className="lyrics-empty">
                    Esta música não possui letra sincronizada confiável — cante acompanhando o playback e os 5 jurados, ou clique em Alertar para nossa equipe adicionar!
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Voltar à galeria
          </button>
          <button type="button" className="btn btn-primary btn-lg" onClick={handleStart}>
            <Play size={18} />
            <span>Começar a Cantar</span>
          </button>
        </div>
      </div>

      {reportModalOpen && (
        <SyncReportModal
          song={effectiveSong}
          activePlayback={selectedPlaybackCandidate}
          currentLyricDelaySec={lyricDelaySec}
          onClose={() => setReportModalOpen(false)}
        />
      )}
    </div>
  );
}
