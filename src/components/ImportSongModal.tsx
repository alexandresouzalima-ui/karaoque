import { useMemo, useState } from 'react';
import {
  X,
  Upload,
  FileAudio,
  FileText,
  Sparkles,
  Loader2,
  Search,
  Clock,
} from 'lucide-react';
import { Difficulty, MusicalMode, Song } from '../types/karaoke';
import { formatDuration, NOTE_NAMES_INTL, NOTE_NAMES_PT } from '../utils/musicTheory';
import {
  extractTargetNotesFromAudio,
  parseLrc,
  SAMPLE_LRC_TEMPLATE,
} from '../utils/lrcParser';
import {
  extractFirstLyricSec,
  searchSyncedLrcCandidates,
  shiftLrcTimestamps,
  SyncedLrcCandidate,
} from '../services/musicDatabase';

interface ImportSongModalProps {
  onClose: () => void;
  onImported: (song: Song) => void;
}

export function ImportSongModal({ onClose, onImported }: ImportSongModalProps) {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [baseKeyIndex, setBaseKeyIndex] = useState(0);
  const [mode, setMode] = useState<MusicalMode>('Maior');
  const [difficulty, setDifficulty] = useState<Difficulty>('Médio');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [lrcText, setLrcText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSearchingLrc, setIsSearchingLrc] = useState(false);
  const [lrcCandidates, setLrcCandidates] = useState<SyncedLrcCandidate[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null);
  const [lrcStatusMsg, setLrcStatusMsg] = useState<string | null>(null);
  const [audioDurationHint, setAudioDurationHint] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  // Live first-lyric timestamp detected in the current LRC textarea
  const currentFirstLyricSec = useMemo(() => {
    if (!lrcText.includes('[')) return null;
    return Math.round(extractFirstLyricSec(lrcText) * 10) / 10;
  }, [lrcText]);

  const handleAudioChange = (file: File | null) => {
    setError(null);
    setLrcStatusMsg(null);
    setAudioFile(file);
    if (file) {
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setTitle(cleanName);
      }
      const url = URL.createObjectURL(file);
      const probe = new Audio(url);
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration)) {
          setAudioDurationHint(probe.duration);
        }
        URL.revokeObjectURL(url);
      };
      probe.onerror = () => URL.revokeObjectURL(url);
    }
  };

  const applyCandidate = (cand: SyncedLrcCandidate) => {
    setSelectedCandidateId(cand.id);
    setLrcText(cand.syncedLyrics);
    if (!artist.trim() && cand.artistName) setArtist(cand.artistName);
    setLrcStatusMsg(
      `Versão aplicada: ${cand.trackName} (${cand.albumName}) • 1ª voz em ${formatDuration(cand.firstLyricSec)} ✓`,
    );
  };

  const handleAutoFetchLrc = async () => {
    const searchStr = `${title} ${artist}`.trim();
    if (!searchStr) {
      setError('Digite o nome da música primeiro para buscar a letra sincronizada.');
      return;
    }
    setError(null);
    setLrcStatusMsg(null);
    setIsSearchingLrc(true);
    try {
      const candidates = await searchSyncedLrcCandidates(searchStr, audioDurationHint);
      setLrcCandidates(candidates);
      if (candidates.length > 0) {
        applyCandidate(candidates[0]);
      } else {
        setError('Não encontramos letra LRC sincronizada com esse nome. Tente simplificar o título.');
      }
    } catch {
      setError('Erro ao buscar letra no LRCLIB.');
    } finally {
      setIsSearchingLrc(false);
    }
  };

  const handleShiftIntroBy = (deltaSec: number) => {
    if (!lrcText.trim()) return;
    setLrcText((prev) => shiftLrcTimestamps(prev, deltaSec));
  };

  const handleSetFirstVocalSec = (targetSec: number) => {
    if (currentFirstLyricSec === null || Number.isNaN(targetSec)) return;
    const delta = Math.max(0, targetSec) - currentFirstLyricSec;
    if (Math.abs(delta) >= 0.05) {
      setLrcText((prev) => shiftLrcTimestamps(prev, delta));
    }
  };

  const handleLrcFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setLrcText(text);
    } catch {
      setError('Não foi possível ler o arquivo .lrc selecionado.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioFile) {
      setError('Selecione um arquivo de áudio (MP3, WAV, OGG ou M4A).');
      return;
    }

    setIsProcessing(true);
    setError(null);

    try {
      const arrayBuffer = await audioFile.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      void ctx.close();

      const duration = audioBuffer.duration;
      const lyrics = parseLrc(lrcText, duration);
      const notes = extractTargetNotesFromAudio(audioBuffer, lyrics, baseKeyIndex, mode);
      const audioUrl = URL.createObjectURL(audioFile);

      const newSong: Song = {
        id: `imported-${Date.now()}`,
        title: title.trim() || audioFile.name.replace(/\.[^/.]+$/, ''),
        artist: artist.trim() || 'Faixa Importada',
        genre: 'Minha Biblioteca',
        difficulty,
        source: 'imported',
        bpm: 110,
        duration,
        baseKeyIndex,
        mode,
        accentFrom: '#ec4899',
        accentTo: '#06b6d4',
        description:
          lyrics.length > 0
            ? `Áudio importado com ${lyrics.length} linhas sincronizadas (1ª voz em ${formatDuration(lyrics[0].start)}).`
            : 'Áudio importado com trilha de pitch extraída automaticamente.',
        notes,
        chords: [],
        lyrics,
        audioUrl,
        audioBuffer,
      };

      onImported(newSong);
    } catch (err) {
      console.error(err);
      setError(
        'Não foi possível decodificar esse arquivo de áudio. Tente um arquivo MP3 ou WAV padrão.',
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <div className="modal-card modal-import">
        <div
          className="modal-banner"
          style={{
            background: 'linear-gradient(135deg, #7c3aed, #ec4899)',
          }}
        >
          <div>
            <span className="badge-glass">Modo Híbrido • Biblioteca Própria</span>
            <h2 id="import-title" className="modal-title">
              Importar Música (MP3/WAV + LRC)
            </h2>
            <p className="modal-subtitle">
              Busque a letra sincronizada certa para a duração do seu áudio e ajuste o segundo da 1ª voz se precisar!
            </p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body import-form">
            <div className="form-row-2">
              <label className="form-field">
                <span>Nome da música *</span>
                <input
                  type="text"
                  required
                  placeholder="Ex: Evidências"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span>Artista / Versão</span>
                <input
                  type="text"
                  placeholder="Ex: Chitãozinho e Xororó"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                />
              </label>
            </div>

            <div className="form-row-3">
              <label className="form-field">
                <span>Tom base da música</span>
                <select
                  value={baseKeyIndex}
                  onChange={(e) => setBaseKeyIndex(Number(e.target.value))}
                >
                  {NOTE_NAMES_INTL.map((note, idx) => (
                    <option key={note} value={idx}>
                      {note} ({NOTE_NAMES_PT[idx]})
                    </option>
                  ))}
                </select>
              </label>

              <label className="form-field">
                <span>Modo</span>
                <select value={mode} onChange={(e) => setMode(e.target.value as MusicalMode)}>
                  <option value="Maior">Maior</option>
                  <option value="Menor">Menor</option>
                </select>
              </label>

              <label className="form-field">
                <span>Dificuldade</span>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                >
                  <option value="Fácil">Fácil</option>
                  <option value="Médio">Médio</option>
                  <option value="Difícil">Difícil</option>
                </select>
              </label>
            </div>

            <div className="upload-dropzone">
              <input
                id="audio-file-input"
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a"
                onChange={(e) => handleAudioChange(e.target.files?.[0] ?? null)}
              />
              <label htmlFor="audio-file-input" className="upload-dropzone-label">
                <FileAudio size={28} />
                {audioFile ? (
                  <div>
                    <strong>{audioFile.name}</strong>
                    <span>
                      {(audioFile.size / (1024 * 1024)).toFixed(2)} MB
                      {audioDurationHint ? ` • Duração: ${formatDuration(audioDurationHint)}` : ''} • Clique para trocar
                    </span>
                  </div>
                ) : (
                  <div>
                    <strong>Escolher arquivo de áudio (MP3, WAV, OGG, M4A)</strong>
                    <span>Processado localmente no seu navegador, sem enviar para servidor</span>
                  </div>
                )}
              </label>
            </div>

            <div className="lrc-section">
              <div className="lrc-header">
                <span className="panel-title">
                  <FileText size={16} />
                  Letra sincronizada (.LRC)
                </span>
                <div className="lrc-tools">
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    disabled={isSearchingLrc || !title.trim()}
                    onClick={() => void handleAutoFetchLrc()}
                  >
                    {isSearchingLrc ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
                    <span>Buscar letra sincronizada (LRCLIB)</span>
                  </button>
                  <label className="btn btn-ghost btn-xs file-inline-btn">
                    <Upload size={13} />
                    <span>Carregar .lrc</span>
                    <input
                      type="file"
                      accept=".lrc,.txt"
                      onChange={(e) => void handleLrcFileUpload(e.target.files?.[0] ?? null)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setLrcText(SAMPLE_LRC_TEMPLATE)}
                  >
                    <Sparkles size={13} />
                    <span>Exemplo</span>
                  </button>
                </div>
              </div>

              {lrcCandidates.length > 1 && (
                <div className="lrc-candidates-box">
                  <span className="lrc-candidates-label">
                    Versões encontradas (escolha a que bate com sua introdução):
                  </span>
                  <div className="lrc-candidates-list">
                    {lrcCandidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        className={`lrc-cand-chip ${selectedCandidateId === cand.id ? 'active' : ''}`}
                        onClick={() => applyCandidate(cand)}
                      >
                        <strong>1ª voz: {formatDuration(cand.firstLyricSec)}</strong>
                        <span>
                          {cand.albumName}
                          {cand.duration ? ` • ${formatDuration(cand.duration)}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {lrcStatusMsg && <div className="mic-ready-banner">{lrcStatusMsg}</div>}

              {currentFirstLyricSec !== null && (
                <div className="intro-sync-editor">
                  <span className="intro-sync-title">
                    <Clock size={14} />
                    <span>1ª voz na letra começa em:</span>
                  </span>
                  <div className="intro-sync-controls">
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={() => handleShiftIntroBy(-1)}
                    >
                      -1s
                    </button>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      max={180}
                      value={currentFirstLyricSec}
                      onChange={(e) => handleSetFirstVocalSec(Number(e.target.value))}
                      className="intro-sec-input"
                      aria-label="Segundo de início da primeira voz"
                    />
                    <span className="intro-unit">s</span>
                    <button
                      type="button"
                      className="sync-btn"
                      onClick={() => handleShiftIntroBy(1)}
                    >
                      +1s
                    </button>
                  </div>
                </div>
              )}

              <textarea
                rows={5}
                placeholder={`[00:25.00] Cole aqui a letra no formato LRC...\nOu clique em "Buscar letra sincronizada (LRCLIB)" acima`}
                value={lrcText}
                onChange={(e) => setLrcText(e.target.value)}
              />
            </div>

            {error && <p className="error-text">{error}</p>}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={isProcessing}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={isProcessing}>
              {isProcessing ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Analisando áudio...</span>
                </>
              ) : (
                <>
                  <Upload size={16} />
                  <span>Adicionar à Galeria</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
