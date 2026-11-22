import { useMemo, useState } from 'react';
import {
  Music2,
  Search,
  Sliders,
  Upload,
  Clock,
  Sparkles,
  Trash2,
  Mic,
  Radio,
} from 'lucide-react';
import { Song } from '../types/karaoke';
import { formatDuration, formatKeyShort } from '../utils/musicTheory';

interface SongGalleryProps {
  songs: Song[];
  bestScores: Record<string, number>;
  micVerified: boolean;
  onSelectSong: (song: Song) => void;
  onOpenImport: () => void;
  onOpenMicTest: () => void;
  onDeleteImported: (songId: string) => void;
}

type FilterTab = 'all' | 'demo' | 'imported';

export function SongGallery({
  songs,
  bestScores,
  micVerified,
  onSelectSong,
  onOpenImport,
  onOpenMicTest,
  onDeleteImported,
}: SongGalleryProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FilterTab>('all');

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((song) => {
      if (tab !== 'all' && song.source !== tab) return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        song.genre.toLowerCase().includes(q)
      );
    });
  }, [songs, query, tab]);

  const importedCount = useMemo(
    () => songs.filter((s) => s.source === 'imported').length,
    [songs],
  );

  return (
    <main className="gallery-page">
      <section className="hero-banner">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-badge">
            <Radio size={14} />
            <span>Funciona no microfone do PC ou Celular</span>
          </div>
          <h1 className="hero-title">
            Solte a voz e descubra sua <span className="gradient-text">nota de 0 a 100</span>
          </h1>
          <p className="hero-desc">
            Escolha uma música da galeria ou importe seu próprio MP3/WAV com letra LRC.
            Ajuste o tom ideal antes de começar e acompanhe as barras de afinação em tempo real.
          </p>
          <div className="hero-features">
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenMicTest}>
              <Mic size={15} />
              <span>{micVerified ? 'Microfone Verificado ✓ (Testar de novo)' : 'Testar Microfone Agora'}</span>
            </button>
            <div className="hero-chip">
              <Sliders size={15} />
              <span>Transposição de tom (-6 a +6)</span>
            </div>
            <div className="hero-chip">
              <Sparkles size={15} />
              <span>Barras estilo SingStar</span>
            </div>
          </div>
        </div>
      </section>

      <section className="gallery-controls">
        <div className="filter-tabs" role="tablist" aria-label="Filtrar galeria">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`tab-btn ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            Todas ({songs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'demo'}
            className={`tab-btn ${tab === 'demo' ? 'active' : ''}`}
            onClick={() => setTab('demo')}
          >
            Demo Prontas ({songs.length - importedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'imported'}
            className={`tab-btn ${tab === 'imported' ? 'active' : ''}`}
            onClick={() => setTab('imported')}
          >
            Importadas ({importedCount})
          </button>
        </div>

        <div className="gallery-right-controls">
          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Buscar música, estilo..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="button" className="btn btn-primary" onClick={onOpenImport}>
            <Upload size={16} />
            <span>Importar Música</span>
          </button>
        </div>
      </section>

      {filteredSongs.length === 0 ? (
        <div className="empty-state">
          <Music2 size={42} />
          <h3>Nenhuma música encontrada</h3>
          <p>
            {tab === 'imported'
              ? 'Você ainda não importou nenhuma faixa própria. Clique em "Importar Música" para enviar um MP3/WAV e letra LRC.'
              : 'Tente outro termo de busca ou limpe os filtros.'}
          </p>
          {tab === 'imported' && (
            <button type="button" className="btn btn-primary" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar minha primeira música</span>
            </button>
          )}
        </div>
      ) : (
        <section className="song-grid">
          {filteredSongs.map((song) => {
            const best = bestScores[song.id];
            return (
              <article
                key={song.id}
                className="song-card"
                onClick={() => onSelectSong(song)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSong(song);
                  }
                }}
              >
                <div
                  className="song-card-banner"
                  style={{
                    background: `linear-gradient(135deg, ${song.accentFrom}, ${song.accentTo})`,
                  }}
                >
                  <div className="song-card-badges">
                    <span className="badge-glass">
                      {song.source === 'imported' ? 'Importada' : song.genre}
                    </span>
                    <span className={`badge-diff diff-${song.difficulty.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`}>
                      {song.difficulty}
                    </span>
                  </div>
                  <div className="song-card-key-badge">
                    Tom {formatKeyShort(song.baseKeyIndex, song.mode)}
                  </div>
                  {song.source === 'imported' && (
                    <button
                      type="button"
                      className="card-delete-btn"
                      title="Remover música importada"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteImported(song.id);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="song-card-body">
                  <h3 className="song-card-title">{song.title}</h3>
                  <p className="song-card-artist">{song.artist}</p>
                  <p className="song-card-desc">{song.description}</p>

                  <div className="song-card-meta">
                    <span>
                      <Clock size={13} /> {formatDuration(song.duration)}
                    </span>
                    <span>
                      <Music2 size={13} /> {song.lyrics.length} versos
                    </span>
                    {best !== undefined && (
                      <span className="best-score-pill">Melhor: {best}/100</span>
                    )}
                  </div>

                  <div className="song-card-footer">
                    <span className="song-card-cta">
                      <Sliders size={15} />
                      Escolher tom, letra e cantar
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
