import { useEffect, useMemo, useState } from 'react';
import {
  RotateCcw,
  Sliders,
  Music2,
  Trophy,
  Flame,
  Award,
  UserPlus,
  X,
  Shuffle,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { RankingEntry, SongResult } from '../types/karaoke';
import { getScoreRank } from '../audio/scoringEngine';
import { getMemesForScore } from '../data/scoreMemes';
import { formatKeyName, formatSemitoneShift } from '../utils/musicTheory';
import { SyncReportModal } from './SyncReportModal';

interface ResultsScreenProps {
  result: SongResult;
  bestScore: number;
  ranking: RankingEntry[];
  onSaveRanking: (playerName: string) => string;
  onReplay: () => void;
  onChangeKey: () => void;
  onBackToGallery: () => void;
}

export function ResultsScreen({
  result,
  bestScore,
  ranking,
  onSaveRanking,
  onReplay,
  onChangeKey,
  onBackToGallery,
}: ResultsScreenProps) {
  const { song, semitoneShift, snapshot } = result;
  const targetScore = snapshot.score;
  const [animatedScore, setAnimatedScore] = useState(0);

  // Meme state (pick random meme for this score tier, allow cycling!)
  const memesForTier = useMemo(() => getMemesForScore(targetScore), [targetScore]);
  const [memeIndex, setMemeIndex] = useState(() =>
    Math.floor(Math.random() * Math.max(1, memesForTier.length)),
  );
  const currentMeme = memesForTier[memeIndex % memesForTier.length];

  // Ranking entry prompt (save name or dismiss!)
  const [playerName, setPlayerName] = useState('');
  const [rankingPromptStatus, setRankingPromptStatus] = useState<'prompt' | 'saved' | 'dismissed'>(
    'prompt',
  );
  const [savedEntryId, setSavedEntryId] = useState<string | null>(null);
  const [rankingScope, setRankingScope] = useState<'song' | 'all'>('song');
  const [reportModalOpen, setReportModalOpen] = useState(false);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const duration = 900;

    const animate = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setAnimatedScore(Math.round(eased * targetScore));
      if (p < 1) raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [targetScore]);

  const rank = getScoreRank(targetScore);
  const total = Math.max(1, snapshot.totalActiveSamples);
  const perfectPct = Math.round((snapshot.perfectSamples / total) * 100);
  const goodPct = Math.round((snapshot.goodSamples / total) * 100);
  const almostPct = Math.round((snapshot.almostSamples / total) * 100);
  const offPct = Math.max(0, 100 - perfectPct - goodPct - almostPct);

  const circumference = 2 * Math.PI * 64;
  const strokeDashoffset = circumference * (1 - animatedScore / 100);

  const displayedRanking = useMemo(() => {
    const base =
      rankingScope === 'song'
        ? ranking.filter((r) => r.songId === song.id)
        : ranking;
    return [...base]
      .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)
      .slice(0, 8);
  }, [ranking, rankingScope, song.id]);

  const handleSubmitRanking = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = playerName.trim();
    if (!trimmed) return;
    const entryId = onSaveRanking(trimmed);
    setSavedEntryId(entryId);
    setRankingPromptStatus('saved');
  };

  return (
    <main className="results-page">
      <div className="results-card">
        <div
          className="results-header"
          style={{
            background: `linear-gradient(135deg, ${song.accentFrom}, ${song.accentTo})`,
          }}
        >
          <span className="badge-glass">Resultado Final • KaraOque?</span>
          <h1 className="results-song-title">{song.title}</h1>
          <p className="results-song-sub">
            {song.artist} • Tom {formatKeyName(song.baseKeyIndex + semitoneShift, song.mode)} (
            {formatSemitoneShift(semitoneShift)})
          </p>
        </div>

        <div className="results-body">
          {/* Score ring + Rank */}
          <div className="results-hero-grid">
            <div className="score-ring-wrap">
              <svg viewBox="0 0 160 160" className="score-ring-svg">
                <circle cx="80" cy="80" r="64" className="score-ring-bg" />
                <circle
                  cx="80"
                  cy="80"
                  r="64"
                  className="score-ring-fg"
                  style={{
                    stroke: rank.color,
                    strokeDasharray: circumference,
                    strokeDashoffset,
                  }}
                />
              </svg>
              <div className="score-ring-center">
                <span className="score-big">{animatedScore}</span>
                <span className="score-denom">de 100</span>
              </div>
            </div>

            <div className="rank-summary">
              <div className="rank-badge-row">
                <span className="rank-letter" style={{ borderColor: rank.color, color: rank.color }}>
                  {rank.grade}
                </span>
                <div>
                  <h2 className="rank-label">{rank.label}</h2>
                  <p className="rank-message">{rank.message}</p>
                </div>
              </div>

              <div className="results-kpis">
                <div className="kpi-box">
                  <Trophy size={16} />
                  <div>
                    <span className="kpi-label">Melhor Nota</span>
                    <strong>{bestScore}/100</strong>
                  </div>
                </div>
                <div className="kpi-box">
                  <Flame size={16} />
                  <div>
                    <span className="kpi-label">Maior Sequência</span>
                    <strong>{snapshot.maxCombo}x</strong>
                  </div>
                </div>
                <div className="kpi-box">
                  <Award size={16} />
                  <div>
                    <span className="kpi-label">No Tom</span>
                    <strong>{perfectPct + goodPct}%</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Meme Card for the score! */}
          <div
            className="meme-card"
            style={{
              background: `linear-gradient(135deg, ${currentMeme.bgFrom}, ${currentMeme.bgTo})`,
            }}
          >
            <div className="meme-card-top-bar">
              <span className="meme-tag">{currentMeme.tag}</span>
              {memesForTier.length > 1 && (
                <button
                  type="button"
                  className="meme-shuffle-btn"
                  onClick={() => setMemeIndex((i) => (i + 1) % memesForTier.length)}
                >
                  <Shuffle size={13} />
                  <span>Outro meme</span>
                </button>
              )}
            </div>

            <div className="meme-frame">
              <div className="meme-caption-top">{currentMeme.topText}</div>
              <div className="meme-emoji-stage" aria-hidden="true">
                {currentMeme.emoji}
              </div>
              <div className="meme-caption-bottom">{currentMeme.bottomText}</div>
            </div>

            <p className="meme-reaction">{currentMeme.reaction}</p>
          </div>

          {/* Save to Ranking prompt (with optional dismiss!) */}
          {rankingPromptStatus === 'prompt' && (
            <form className="ranking-prompt-card" onSubmit={handleSubmitRanking}>
              <div className="ranking-prompt-header">
                <div className="ranking-prompt-title">
                  <UserPlus size={18} />
                  <span>Quer registrar sua nota no Ranking?</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setRankingPromptStatus('dismissed')}
                >
                  <X size={14} />
                  <span>Dispensar</span>
                </button>
              </div>
              <div className="ranking-prompt-controls">
                <input
                  type="text"
                  maxLength={28}
                  placeholder="Digite seu nome ou apelido..."
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  className="ranking-name-input"
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!playerName.trim()}
                >
                  <Trophy size={15} />
                  <span>Salvar no Ranking</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setRankingPromptStatus('dismissed')}
                >
                  Não colocar nome
                </button>
              </div>
            </form>
          )}

          {rankingPromptStatus === 'saved' && (
            <div className="mic-ready-banner">
              <CheckCircle2 size={18} />
              <span>Sua nota foi salva no Ranking! Confira sua posição abaixo.</span>
            </div>
          )}

          {/* Leaderboard preview right on Results screen */}
          {ranking.length > 0 && (
            <div className="results-section">
              <div className="ranking-section-head">
                <h3>
                  <Trophy size={15} /> Ranking {rankingScope === 'song' ? 'desta Música' : 'Geral'}
                </h3>
                <div className="mini-tab-group">
                  <button
                    type="button"
                    className={`mini-tab ${rankingScope === 'song' ? 'active' : ''}`}
                    onClick={() => setRankingScope('song')}
                  >
                    Desta música
                  </button>
                  <button
                    type="button"
                    className={`mini-tab ${rankingScope === 'all' ? 'active' : ''}`}
                    onClick={() => setRankingScope('all')}
                  >
                    Geral
                  </button>
                </div>
              </div>

              {displayedRanking.length === 0 ? (
                <p className="lyrics-empty">
                  Ninguém entrou no ranking desta música ainda. Seja o(a) primeiro(a)!
                </p>
              ) : (
                <div className="ranking-list">
                  {displayedRanking.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className={`ranking-row ${entry.id === savedEntryId ? 'ranking-highlight' : ''} ${idx < 3 ? `ranking-top-${idx + 1}` : ''}`}
                    >
                      <span className="ranking-pos">
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                      </span>
                      <div className="ranking-info">
                        <strong className="ranking-player">{entry.playerName}</strong>
                        <span className="ranking-song">{entry.songTitle}</span>
                      </div>
                      <div className="ranking-score-col">
                        <span className="ranking-grade">{entry.grade}</span>
                        <strong className="ranking-score">{entry.score}/100</strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Accuracy distribution */}
          <div className="results-section">
            <h3>Distribuição de Afinação</h3>
            <div className="breakdown-bars">
              <div className="breakdown-row">
                <span className="b-label">Perfeito</span>
                <div className="b-track">
                  <div className="b-fill b-perfect" style={{ width: `${perfectPct}%` }} />
                </div>
                <span className="b-val">{perfectPct}%</span>
              </div>
              <div className="breakdown-row">
                <span className="b-label">Bom</span>
                <div className="b-track">
                  <div className="b-fill b-good" style={{ width: `${goodPct}%` }} />
                </div>
                <span className="b-val">{goodPct}%</span>
              </div>
              <div className="breakdown-row">
                <span className="b-label">Quase lá</span>
                <div className="b-track">
                  <div className="b-fill b-almost" style={{ width: `${almostPct}%` }} />
                </div>
                <span className="b-val">{almostPct}%</span>
              </div>
              <div className="breakdown-row">
                <span className="b-label">Fora / Silêncio</span>
                <div className="b-track">
                  <div className="b-fill b-off" style={{ width: `${offPct}%` }} />
                </div>
                <span className="b-val">{offPct}%</span>
              </div>
            </div>
          </div>

          {/* Accuracy over time mini chart */}
          {snapshot.timeline.length >= 2 && (
            <div className="results-section">
              <h3>Desempenho ao Longo da Música</h3>
              <div className="timeline-chart">
                {snapshot.timeline.map((bucket, idx) => (
                  <div
                    key={idx}
                    className="timeline-bar-wrap"
                    title={`${bucket.time}s: ${bucket.accuracy}%`}
                  >
                    <div
                      className="timeline-bar"
                      style={{
                        height: `${Math.max(8, bucket.accuracy)}%`,
                        background:
                          bucket.accuracy >= 75
                            ? '#22d3ee'
                            : bucket.accuracy >= 48
                              ? '#a78bfa'
                              : '#fb7185',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="results-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onReplay}>
              <RotateCcw size={18} />
              <span>Cantar Novamente</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={onChangeKey}>
              <Sliders size={17} />
              <span>Mudar o Tom</span>
            </button>
            <button type="button" className="btn btn-ghost" onClick={onBackToGallery}>
              <Music2 size={17} />
              <span>Voltar à Galeria</span>
            </button>
          </div>

          <div className="results-report-row">
            <button
              type="button"
              className="btn-report-link"
              onClick={() => setReportModalOpen(true)}
            >
              <AlertTriangle size={14} />
              <span>A letra estava fora de sincronia ou fora de ordem? Avise a equipe</span>
            </button>
          </div>
        </div>
      </div>

      {reportModalOpen && (
        <SyncReportModal
          song={song}
          activePlayback={
            song.playbackCandidates?.find((c) => c.videoId === song.youtubeVideoId) ?? null
          }
          onClose={() => setReportModalOpen(false)}
        />
      )}
    </main>
  );
}
