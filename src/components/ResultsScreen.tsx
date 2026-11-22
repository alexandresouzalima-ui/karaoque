import { useEffect, useState } from 'react';
import { RotateCcw, Sliders, Music2, Trophy, Flame, Award } from 'lucide-react';
import { SongResult } from '../types/karaoke';
import { getScoreRank } from '../audio/scoringEngine';
import { formatKeyName, formatSemitoneShift } from '../utils/musicTheory';

interface ResultsScreenProps {
  result: SongResult;
  bestScore: number;
  onReplay: () => void;
  onChangeKey: () => void;
  onBackToGallery: () => void;
}

export function ResultsScreen({
  result,
  bestScore,
  onReplay,
  onChangeKey,
  onBackToGallery,
}: ResultsScreenProps) {
  const { song, semitoneShift, snapshot } = result;
  const targetScore = snapshot.score;
  const [animatedScore, setAnimatedScore] = useState(0);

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
                    <span className="kpi-label">Precisão Boa/Perfeita</span>
                    <strong>{perfectPct + goodPct}%</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>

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
                          bucket.accuracy >= 80
                            ? '#22d3ee'
                            : bucket.accuracy >= 55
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
        </div>
      </div>
    </main>
  );
}
