import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { PlaybackCandidate, Song, SyncIssueType } from '../types/karaoke';
import { sendSyncReport, SyncReportResponse } from '../services/syncReportClient';
import { normalizeOverrideKey } from '../data/songSyncOverrides';
import { registerReportedSongWatch } from '../utils/storage';
import { formatDuration } from '../utils/musicTheory';

interface SyncReportModalProps {
  song: Song;
  activePlayback?: PlaybackCandidate | null;
  currentLyricDelaySec?: number;
  currentPlaybackSec?: number;
  onClose: () => void;
}

const ISSUE_OPTIONS: Array<{ id: SyncIssueType; title: string; hint: string }> = [
  {
    id: 'lyrics_out_of_order',
    title: 'Letra fora de ordem / versos trocados',
    hint: 'Estrofes ou refrão aparecem na ordem errada ou pulam trechos',
  },
  {
    id: 'lyrics_early',
    title: 'Letra adiantada',
    hint: 'A letra passa antes de a voz entrar na música',
  },
  {
    id: 'lyrics_late',
    title: 'Letra atrasada',
    hint: 'A voz começa antes da letra aparecer na tela',
  },
  {
    id: 'wrong_lyrics',
    title: 'Letra errada / outra versão',
    hint: 'Letra de outra música ou versão ao vivo/acústica diferente',
  },
  {
    id: 'wrong_playback',
    title: 'Playback errado / intro longa',
    hint: 'Áudio errado, cover fora do tempo ou vinheta longa no início',
  },
];

export function SyncReportModal({
  song,
  activePlayback,
  currentLyricDelaySec = 0,
  currentPlaybackSec,
  onClose,
}: SyncReportModalProps) {
  const [issueType, setIssueType] = useState<SyncIssueType>('lyrics_out_of_order');
  const [comment, setComment] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [includeDelay, setIncludeDelay] = useState(Math.abs(currentLyricDelaySec) >= 0.1);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SyncReportResponse | null>(null);

  const effectiveVideoId = activePlayback?.videoId ?? song.youtubeVideoId ?? null;
  const effectiveDuration = activePlayback?.seconds ?? song.duration;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setResult(null);

    const resp = await sendSyncReport({
      songId: song.id,
      songTitle: song.title,
      songArtist: song.artist,
      songGenre: song.genre,
      songSource: song.source,
      issueType,
      comment: comment.trim() || undefined,
      reporterName: reporterName.trim() || undefined,
      suggestedDelaySec:
        includeDelay && Math.abs(currentLyricDelaySec) >= 0.1
          ? Math.round(currentLyricDelaySec * 10) / 10
          : null,
      reportedAtPlaybackSec:
        currentPlaybackSec !== undefined && currentPlaybackSec > 0
          ? Math.round(currentPlaybackSec * 10) / 10
          : null,
      youtubeVideoId: effectiveVideoId,
      playbackTitle: activePlayback?.title ?? null,
      playbackAuthor: activePlayback?.author ?? null,
      playbackDurationSec: effectiveDuration ? Math.round(effectiveDuration) : null,
      lrcId: song.selectedLrcId ?? null,
      lrcAlbumName: song.lrcAlbumName ?? null,
      lrcDurationSec: song.lrcDurationSec ?? null,
      firstLyricSec:
        song.lyrics.length > 0 ? Math.round(song.lyrics[0].start * 10) / 10 : null,
      lyricsCount: song.lyrics.length,
      syncConfidence: song.syncConfidence ?? null,
      syncDurationDiffSec: song.syncDurationDiffSec ?? null,
    });

    setSubmitting(false);
    setResult(resp);
    if (resp.ok) {
      registerReportedSongWatch({
        songId: song.id,
        songKey: normalizeOverrideKey(song.title, song.artist),
        songTitle: song.title,
        songArtist: song.artist,
        issueType,
        issueNumber: resp.issueNumber,
        reportedAt: Date.now(),
      });
    }
  };

  return (
    <div
      className="modal-overlay sync-report-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-report-title"
    >
      <div className="modal-card modal-sync-report">
        <div className="sync-report-header">
          <div className="sync-report-header-left">
            <div className="sync-report-icon">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h2 id="sync-report-title" className="sync-report-title">
                Reportar Fora de Sincronia
              </h2>
              <p className="sync-report-sub">
                <strong>{song.title}</strong> — {song.artist}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={19} />
          </button>
        </div>

        {result?.ok ? (
          <div className="sync-report-success">
            <CheckCircle2 size={44} className="sync-report-success-icon" />
            <h3>Alerta enviado com sucesso!</h3>
            <p>
              {result.message ||
                'Recebemos o alerta no repositório da equipe e vamos corrigir a sincronia desta música.'}
              {' '}Assim que ficar pronta para cantar, avisaremos no <strong>sino 🔔</strong> no topo da tela!
            </p>
            {result.issueUrl && (
              <a
                href={result.issueUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sync-report-issue-link"
              >
                <span>Acompanhar solicitação #{result.issueNumber}</span>
                <ExternalLink size={14} />
              </a>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={onClose}
            >
              Voltar para a música
            </button>
          </div>
        ) : (
          <form className="sync-report-form" onSubmit={handleSubmit}>
            <div className="sync-report-section">
              <span className="sync-report-label">Qual problema você notou?</span>
              <div className="sync-issue-grid">
                {ISSUE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`sync-issue-option ${issueType === opt.id ? 'active' : ''}`}
                    onClick={() => setIssueType(opt.id)}
                  >
                    <strong>{opt.title}</strong>
                    <span>{opt.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {Math.abs(currentLyricDelaySec) >= 0.1 && (
              <label className="sync-report-checkbox">
                <input
                  type="checkbox"
                  checked={includeDelay}
                  onChange={(e) => setIncludeDelay(e.target.checked)}
                />
                <span>
                  Enviar meu ajuste manual (
                  <strong>
                    {currentLyricDelaySec > 0
                      ? `+${currentLyricDelaySec.toFixed(1)}s`
                      : `${currentLyricDelaySec.toFixed(1)}s`}
                  </strong>
                  ) como sugestão para a equipe
                </span>
              </label>
            )}

            <div className="sync-report-section">
              <label className="sync-report-label" htmlFor="sync-report-comment">
                Detalhes adicionais (opcional)
              </label>
              <textarea
                id="sync-report-comment"
                className="sync-report-textarea"
                rows={2}
                maxLength={400}
                placeholder="Ex.: O refrão entra 4s atrasado, ou a 1ª voz começa em 0:22..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>

            <div className="sync-report-section">
              <label className="sync-report-label" htmlFor="sync-report-name">
                Seu nome ou apelido (opcional)
              </label>
              <input
                id="sync-report-name"
                type="text"
                className="sync-report-input"
                maxLength={60}
                placeholder="Ex.: Alexandre"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
              />
            </div>

            <div className="sync-report-diagnostics">
              <span>
                Dados técnicos enviados automaticamente:
                {effectiveVideoId ? ` Playback ${effectiveVideoId}` : ' Áudio local'}
                {effectiveDuration ? ` (${formatDuration(effectiveDuration)})` : ''}
                {song.selectedLrcId ? ` • Letra #${song.selectedLrcId}` : ''}
                {song.lrcDurationSec ? ` (${formatDuration(song.lrcDurationSec)})` : ''}
                {currentPlaybackSec && currentPlaybackSec > 0
                  ? ` • Aos ${formatDuration(currentPlaybackSec)}`
                  : ''}
              </span>
            </div>

            {result && !result.ok && (
              <p className="error-text">{result.error}</p>
            )}

            <div className="sync-report-footer">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClose}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-warning btn-sm"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="spin" />
                    <span>Enviando alerta...</span>
                  </>
                ) : (
                  <>
                    <Send size={15} />
                    <span>Enviar Alerta</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
