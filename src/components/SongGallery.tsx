import { useCallback, useEffect, useMemo, useState } from 'react';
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
  Heart,
  Flame,
  Globe,
  Loader2,
  Zap,
} from 'lucide-react';
import { Song } from '../types/karaoke';
import { formatDuration, formatKeyShort } from '../utils/musicTheory';
import {
  OnlineCatalogEntry,
  onlineEntryToSong,
  QUICK_ONLINE_SEARCHES,
  searchOnlineCatalog,
} from '../services/musicDatabase';

interface SongGalleryProps {
  songs: Song[];
  bestScores: Record<string, number>;
  favoriteIds: string[];
  playCounts: Record<string, number>;
  micVerified: boolean;
  onSelectSong: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onOpenImport: () => void;
  onOpenMicTest: () => void;
  onDeleteSong: (songId: string) => void;
}

type FilterTab = 'all' | 'online' | 'favorites' | 'imported';

export function SongGallery({
  songs,
  bestScores,
  favoriteIds,
  playCounts,
  micVerified,
  onSelectSong,
  onToggleFavorite,
  onOpenImport,
  onOpenMicTest,
  onDeleteSong,
}: SongGalleryProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FilterTab>('all');

  // Online database search state (LRCLIB + Audius + iTunes BR)
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<OnlineCatalogEntry[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineSearchedOnce, setOnlineSearchedOnce] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const runOnlineSearch = useCallback(async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setOnlineQuery(clean);
    setOnlineLoading(true);
    setOnlineError(null);
    setOnlineSearchedOnce(true);

    try {
      const found = await searchOnlineCatalog(clean);
      setOnlineResults(found);
      if (found.length === 0) {
        setOnlineError('Nenhuma música encontrada para essa busca. Tente outro nome ou artista.');
      }
    } catch {
      setOnlineError('Não foi possível consultar o banco online agora. Verifique sua conexão.');
    } finally {
      setOnlineLoading(false);
    }
  }, []);

  // Automatically load an initial Brazilian classic hit when user switches to Online tab for the first time
  useEffect(() => {
    if (tab === 'online' && !onlineSearchedOnce && !onlineLoading) {
      void runOnlineSearch('Evidências Chitãozinho');
    }
  }, [tab, onlineSearchedOnce, onlineLoading, runOnlineSearch]);

  // Favorites & Most Played playlist (sorted by favorite first, then play count)
  const favoritesAndMostPlayed = useMemo(() => {
    return songs
      .filter((s) => favoriteSet.has(s.id) || (playCounts[s.id] ?? 0) > 0)
      .sort((a, b) => {
        const aFav = favoriteSet.has(a.id) ? 1 : 0;
        const bFav = favoriteSet.has(b.id) ? 1 : 0;
        if (bFav !== aFav) return bFav - aFav;
        return (playCounts[b.id] ?? 0) - (playCounts[a.id] ?? 0);
      });
  }, [songs, favoriteSet, playCounts]);

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base =
      tab === 'favorites'
        ? favoritesAndMostPlayed
        : tab === 'imported'
          ? songs.filter((s) => s.source === 'imported')
          : songs;

    return base.filter((song) => {
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q) ||
        song.genre.toLowerCase().includes(q)
      );
    });
  }, [songs, favoritesAndMostPlayed, query, tab]);

  const importedCount = useMemo(
    () => songs.filter((s) => s.source === 'imported').length,
    [songs],
  );

  const handleOnlineFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runOnlineSearch(onlineQuery);
  };

  return (
    <main className="gallery-page">
      <section className="hero-banner">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-badge">
            <Radio size={14} />
            <span>PC ou Celular • Sem Comerciais • Afinação Divertida</span>
          </div>
          <h1 className="hero-title">
            Solte a voz e descubra sua <span className="gradient-text">nota de 0 a 100</span>
          </h1>
          <p className="hero-desc">
            Cante músicas prontas, pesquise no <strong>Banco Online com letras sincronizadas</strong>{' '}
            sem comerciais ou importe seus próprios MP3/LRC. Ajuste o tom, dispute o ranking e dê
            risada com os memes da sua nota!
          </p>
          <div className="hero-features">
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenMicTest}>
              <Mic size={15} />
              <span>
                {micVerified ? 'Microfone Verificado ✓ (Testar)' : 'Testar Microfone Agora'}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setTab('online')}
            >
              <Globe size={15} />
              <span>Buscar no Banco Online</span>
            </button>
            <div className="hero-chip">
              <Sliders size={15} />
              <span>Tom (-6 a +6)</span>
            </div>
            <div className="hero-chip">
              <Sparkles size={15} />
              <span>Memes + Ranking</span>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Favorites & Most Played Shelf */}
      {favoritesAndMostPlayed.length > 0 && tab !== 'favorites' && (
        <section className="favorites-shelf">
          <div className="shelf-header">
            <div className="shelf-title">
              <Flame size={17} />
              <span>Playlist: Favoritas & Mais Tocadas</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setTab('favorites')}
            >
              Ver todas ({favoritesAndMostPlayed.length})
            </button>
          </div>
          <div className="shelf-scroll">
            {favoritesAndMostPlayed.slice(0, 8).map((song) => {
              const plays = playCounts[song.id] ?? 0;
              const isFav = favoriteSet.has(song.id);
              return (
                <button
                  key={song.id}
                  type="button"
                  className="shelf-pill-card"
                  onClick={() => onSelectSong(song)}
                >
                  <span
                    className="shelf-dot"
                    style={{
                      background: `linear-gradient(135deg, ${song.accentFrom}, ${song.accentTo})`,
                    }}
                  >
                    {isFav ? <Heart size={13} fill="currentColor" /> : <Music2 size={13} />}
                  </span>
                  <span className="shelf-pill-info">
                    <strong>{song.title}</strong>
                    <span>
                      {song.artist}
                      {plays > 0 ? ` • ${plays}x tocada` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Navigation Tabs + Search */}
      <section className="gallery-controls">
        <div className="filter-tabs" role="tablist" aria-label="Filtrar galeria">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`tab-btn ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            Galeria ({songs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'online'}
            className={`tab-btn tab-online ${tab === 'online' ? 'active' : ''}`}
            onClick={() => setTab('online')}
          >
            <Globe size={14} />
            <span>Banco Online</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'favorites'}
            className={`tab-btn ${tab === 'favorites' ? 'active' : ''}`}
            onClick={() => setTab('favorites')}
          >
            <Heart size={14} />
            <span>Favoritos ({favoritesAndMostPlayed.length})</span>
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

        {tab !== 'online' && (
          <div className="gallery-right-controls">
            <div className="search-box">
              <Search size={16} />
              <input
                type="text"
                placeholder="Filtrar música ou artista..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-primary" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar MP3</span>
            </button>
          </div>
        )}
      </section>

      {/* ==================== ONLINE MUSIC DATABASE VIEW ==================== */}
      {tab === 'online' ? (
        <section className="online-db-section">
          <div className="online-search-card">
            <div className="online-search-head">
              <div>
                <h2 className="online-title">
                  <Zap size={18} /> Banco Online de Músicas & Letras (Sem Comerciais)
                </h2>
                <p className="online-subtitle">
                  Busca rápida em tempo real combinando letras sincronizadas (LRCLIB) + streaming
                  direto sem anúncios (Audius / Catálogo Rápido).
                </p>
              </div>
            </div>

            <form className="online-search-form" onSubmit={handleOnlineFormSubmit}>
              <div className="online-search-input-wrap">
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Digite o nome da música ou artista (ex: Evidências, Legião Urbana, Adele)..."
                  value={onlineQuery}
                  onChange={(e) => setOnlineQuery(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={onlineLoading || !onlineQuery.trim()}
              >
                {onlineLoading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
                <span>{onlineLoading ? 'Buscando...' : 'Buscar'}</span>
              </button>
            </form>

            <div className="quick-chips-row">
              <span className="quick-chips-label">Sugestões rápidas:</span>
              {QUICK_ONLINE_SEARCHES.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="quick-search-chip"
                  onClick={() => void runOnlineSearch(term)}
                >
                  {term}
                </button>
              ))}
            </div>
          </div>

          {onlineLoading ? (
            <div className="empty-state">
              <Loader2 size={36} className="spin" />
              <h3>Consultando banco de músicas e letras...</h3>
              <p>Buscando letras sincronizadas e áudio sem comerciais.</p>
            </div>
          ) : onlineError ? (
            <div className="empty-state">
              <Globe size={38} />
              <h3>Ops!</h3>
              <p>{onlineError}</p>
            </div>
          ) : (
            <div className="song-grid">
              {onlineResults.map((entry) => {
                const isFav = favoriteSet.has(entry.id);
                const audioBadge =
                  entry.audioMode === 'full'
                    ? 'Áudio Completo • Sem Anúncios'
                    : entry.audioMode === 'preview'
                      ? 'Áudio Rápido 30s • Sem Anúncios'
                      : 'Base Musical + Letra LRC';
                const audioBadgeCls =
                  entry.audioMode === 'full'
                    ? 'audio-badge-full'
                    : entry.audioMode === 'preview'
                      ? 'audio-badge-preview'
                      : 'audio-badge-synth';

                return (
                  <article
                    key={entry.id}
                    className="song-card online-card"
                    onClick={() => onSelectSong(onlineEntryToSong(entry))}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSong(onlineEntryToSong(entry));
                      }
                    }}
                  >
                    <div
                      className="song-card-banner online-banner"
                      style={
                        entry.coverUrl
                          ? {
                              backgroundImage: `linear-gradient(180deg, rgba(7,8,17,0.35), rgba(7,8,17,0.88)), url(${entry.coverUrl})`,
                              backgroundSize: 'cover',
                              backgroundPosition: 'center',
                            }
                          : {
                              background: 'linear-gradient(135deg, #0ea5e9, #8b5cf6)',
                            }
                      }
                    >
                      <div className="song-card-badges">
                        <span className={`badge-audio ${audioBadgeCls}`}>{audioBadge}</span>
                        <button
                          type="button"
                          className={`card-fav-btn ${isFav ? 'is-fav' : ''}`}
                          title={isFav ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(onlineEntryToSong(entry));
                          }}
                        >
                          <Heart size={15} fill={isFav ? 'currentColor' : 'none'} />
                        </button>
                      </div>

                      <div className="online-banner-bottom">
                        <span className="badge-glass">
                          {entry.hasSyncedLyrics ? 'Letra Sincronizada ✓' : 'Áudio Direto'}
                        </span>
                      </div>
                    </div>

                    <div className="song-card-body">
                      <h3 className="song-card-title">{entry.title}</h3>
                      <p className="song-card-artist">{entry.artist}</p>

                      <div className="song-card-meta">
                        <span>
                          <Clock size={13} />{' '}
                          {formatDuration(entry.audioMode === 'preview' ? 30 : entry.duration)}
                        </span>
                        <span>{entry.genre}</span>
                      </div>

                      <div className="song-card-footer">
                        <span className="song-card-cta">
                          <Sliders size={15} />
                          Escolher tom e cantar agora
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : filteredSongs.length === 0 ? (
        <div className="empty-state">
          {tab === 'favorites' ? <Heart size={42} /> : <Music2 size={42} />}
          <h3>
            {tab === 'favorites'
              ? 'Sua playlist de Favoritos & Mais Tocadas está vazia'
              : 'Nenhuma música encontrada'}
          </h3>
          <p>
            {tab === 'favorites'
              ? 'Clique no coração ❤️ em qualquer música (ou cante uma faixa) para montar automaticamente sua playlist de favoritas e mais tocadas.'
              : tab === 'imported'
                ? 'Você ainda não importou nenhuma faixa própria. Clique em "Importar MP3" para enviar um áudio e letra LRC.'
                : 'Tente outro termo de busca ou procure no Banco Online.'}
          </p>
          {tab === 'imported' && (
            <button type="button" className="btn btn-primary" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar minha primeira música</span>
            </button>
          )}
          {tab === 'favorites' && (
            <button type="button" className="btn btn-primary" onClick={() => setTab('all')}>
              <Music2 size={16} />
              <span>Explorar Galeria</span>
            </button>
          )}
        </div>
      ) : (
        <section className="song-grid">
          {filteredSongs.map((song) => {
            const best = bestScores[song.id];
            const plays = playCounts[song.id] ?? 0;
            const isFav = favoriteSet.has(song.id);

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
                  style={
                    song.coverUrl
                      ? {
                          backgroundImage: `linear-gradient(180deg, rgba(7,8,17,0.32), rgba(7,8,17,0.86)), url(${song.coverUrl})`,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }
                      : {
                          background: `linear-gradient(135deg, ${song.accentFrom}, ${song.accentTo})`,
                        }
                  }
                >
                  <div className="song-card-badges">
                    <span className="badge-glass">
                      {song.source === 'imported'
                        ? 'Importada'
                        : song.source === 'online'
                          ? 'Online'
                          : song.genre}
                    </span>
                    <div className="card-top-right-actions">
                      <span
                        className={`badge-diff diff-${song.difficulty
                          .toLowerCase()
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')}`}
                      >
                        {song.difficulty}
                      </span>
                      <button
                        type="button"
                        className={`card-fav-btn ${isFav ? 'is-fav' : ''}`}
                        title={isFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(song);
                        }}
                      >
                        <Heart size={15} fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>

                  <div className="song-card-bottom-badges">
                    <div className="song-card-key-badge">
                      Tom {formatKeyShort(song.baseKeyIndex, song.mode)}
                    </div>
                    {plays > 0 && (
                      <span className="plays-badge">
                        <Flame size={12} /> {plays}x
                      </span>
                    )}
                  </div>

                  {(song.source === 'imported' || song.source === 'online') && (
                    <button
                      type="button"
                      className="card-delete-btn"
                      title="Remover música da galeria"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSong(song.id);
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
