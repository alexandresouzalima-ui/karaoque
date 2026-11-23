import { useMemo, useState } from 'react';
import { X, Trophy, Trash2, Music2 } from 'lucide-react';
import { RankingEntry } from '../types/karaoke';
import { formatSemitoneShift } from '../utils/musicTheory';

interface RankingModalProps {
  entries: RankingEntry[];
  onClearAll: () => void;
  onClose: () => void;
}

export function RankingModal({ entries, onClearAll, onClose }: RankingModalProps) {
  const [selectedSongId, setSelectedSongId] = useState<string>('all');

  const uniqueSongs = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach((e) => {
      if (!map.has(e.songId)) map.set(e.songId, e.songTitle);
    });
    return [...map.entries()];
  }, [entries]);

  const filtered = useMemo(() => {
    const base =
      selectedSongId === 'all'
        ? entries
        : entries.filter((e) => e.songId === selectedSongId);
    return [...base].sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
  }, [entries, selectedSongId]);

  const getMedal = (idx: number) => {
    if (idx === 0) return '🥇';
    if (idx === 1) return '🥈';
    if (idx === 2) return '🥉';
    return `#${idx + 1}`;
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="ranking-title">
      <div className="modal-card modal-ranking">
        <div
          className="modal-banner"
          style={{
            background: 'linear-gradient(135deg, #f59e0b, #ec4899)',
          }}
        >
          <div>
            <span className="badge-glass">Hall da Fama • KaraOque?</span>
            <h2 id="ranking-title" className="modal-title">
              Ranking dos Cantores
            </h2>
            <p className="modal-subtitle">
              As maiores notas registradas no palco (salvo localmente neste aparelho).
            </p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body ranking-modal-body">
          {entries.length > 0 && (
            <div className="ranking-filter-row">
              <label className="form-field ranking-select-field">
                <span>Filtrar por música</span>
                <select
                  value={selectedSongId}
                  onChange={(e) => setSelectedSongId(e.target.value)}
                >
                  <option value="all">Todas as músicas ({entries.length})</option>
                  {uniqueSongs.map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClearAll}
                title="Limpar todo o ranking"
              >
                <Trash2 size={15} />
                <span>Limpar ranking</span>
              </button>
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="empty-state">
              <Trophy size={40} />
              <h3>O pódio ainda está vazio!</h3>
              <p>
                Cante uma música e coloque seu nome no final para estrear o Ranking do KaraOque?.
              </p>
            </div>
          ) : (
            <div className="ranking-list">
              {filtered.map((entry, idx) => (
                <div
                  key={entry.id}
                  className={`ranking-row ${idx < 3 ? `ranking-top-${idx + 1}` : ''}`}
                >
                  <span className="ranking-pos">{getMedal(idx)}</span>
                  <div className="ranking-info">
                    <strong className="ranking-player">{entry.playerName}</strong>
                    <span className="ranking-song">
                      <Music2 size={12} /> {entry.songTitle} • {entry.artist} (
                      {formatSemitoneShift(entry.semitoneShift)})
                    </span>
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

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
