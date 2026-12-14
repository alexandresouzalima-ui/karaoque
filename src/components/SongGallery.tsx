import { useCallback, useMemo, useState } from 'react';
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
  ArrowDownAZ,
  Users,
  Play,
  PlusCircle,
  Filter,
} from 'lucide-react';
import { Song } from '../types/karaoke';
import {
  KARAOKE_CATALOG_1000,
  MUSIC_STYLE_FILTERS,
  MusicStyleFilter,
  TopKaraokeItem,
} from '../data/top200Karaoke';
import { formatDuration, formatKeyShort } from '../utils/musicTheory';
import {
  loadSongFromTop200Item,
  OnlineCatalogEntry,
  onlineEntryToSong,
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
type OnlineSortMode = 'title' | 'artist';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const SEARCH_ALIASES: Record<string, string> = {
  cbjr: 'charlie brown jr',
  katsay: 'katseye',
  katsey: 'katseye',
  kpop: 'k-pop',
};

function normalizeSearchQuery(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return SEARCH_ALIASES[clean] ?? clean;
}

function firstLetterOf(text: string): string {
  const norm = text
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const match = norm.match(/[A-Z]/);
  return match ? match[0] : '#';
}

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

  // Online 1,000-song catalog & Full-Song Search state
  const [onlineSort, setOnlineSort] = useState<OnlineSortMode>('title');
  const [selectedStyle, setSelectedStyle] = useState<MusicStyleFilter>('Todos');
  const [selectedLetter, setSelectedLetter] = useState<string>('ALL');
  const [visibleLimit, setVisibleLimit] = useState<number>(200);
  const [onlineQuery, setOnlineQuery] = useState('');
  const [loadingTopId, setLoadingTopId] = useState<string | null>(null);
  const [customSearchResults, setCustomSearchResults] = useState<OnlineCatalogEntry[] | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const styleCounts = useMemo(() => {
    const counts: Record<string, number> = { Todos: KARAOKE_CATALOG_1000.length };
    for (const item of KARAOKE_CATALOG_1000) {
      counts[item.genre] = (counts[item.genre] ?? 0) + 1;
    }
    return counts;
  }, []);

  const sortedCatalog = useMemo(() => {
    const q = normalizeSearchQuery(onlineQuery);
    const filtered = KARAOKE_CATALOG_1000.filter((item) => {
      if (selectedStyle !== 'Todos' && item.genre !== selectedStyle) return false;
      if (selectedLetter !== 'ALL') {
        const keyStr = onlineSort === 'artist' ? item.artist : item.title;
        if (firstLetterOf(keyStr) !== selectedLetter) return false;
      }
      if (!q) return true;
      const normTitle = item.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const normArtist = item.artist
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const normGenre = item.genre
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return normTitle.includes(q) || normArtist.includes(q) || normGenre.includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (onlineSort === 'artist') {
        const artistCmp = a.artist.localeCompare(b.artist, 'pt-BR', { sensitivity: 'base' });
        if (artistCmp !== 0) return artistCmp;
        return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
      }
      return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
    });
  }, [onlineQuery, onlineSort, selectedLetter, selectedStyle]);

  const displayedCatalog = useMemo(
    () => sortedCatalog.slice(0, visibleLimit),
    [sortedCatalog, visibleLimit],
  );
  const remainingCount = Math.max(0, sortedCatalog.length - displayedCatalog.length);

  const handleOpenTop200Song = useCallback(
    async (item: TopKaraokeItem) => {
      setLoadingTopId(item.id);
      setOnlineError(null);
      try {
        const loaded = await loadSongFromTop200Item(item);
        if (loaded) {
          onSelectSong(loaded);
        } else {
          setOnlineError(
            `Não foi possível carregar o playback de estúdio para "${item.title}" neste servidor agora. Tente outra música, use as faixas Demo ou importe seu MP3.`,
          );
        }
      } catch {
        setOnlineError('Erro de conexão ao carregar a música completa do banco online.');
      } finally {
        setLoadingTopId(null);
      }
    },
    [onSelectSong],
  );

  const handleRunCustomOnlineSearch = useCallback(async (term: string) => {
    const clean = term.trim();
    if (!clean) {
      setCustomSearchResults(null);
      return;
    }
    setOnlineLoading(true);
    setOnlineError(null);
    try {
      const found = await searchOnlineCatalog(clean);
      setCustomSearchResults(found);
      if (found.length === 0) {
        setOnlineError(
          'Nenhuma música completa com letra sincronizada encontrada para essa busca. Tente outro título ou artista.',
        );
      }
    } catch {
      setOnlineError('Não foi possível consultar o banco online agora.');
    } finally {
      setOnlineLoading(false);
    }
  }, []);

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
    void handleRunCustomOnlineSearch(onlineQuery);
  };

  return (
    <main className="gallery-page">
      <section className="hero-banner">
        <div className="hero-glow" aria-hidden="true" />
        <div className="hero-content">
          <div className="hero-badge">
            <Radio size={14} />
            <span>Palco The Voice (5 Jurados) • Apenas Músicas Completas • Sem Anúncios</span>
          </div>
          <h1 className="hero-title">
            Vire as 5 cadeiras e busque a <span className="gradient-text">nota de 0 a 100</span>
          </h1>
          <p className="hero-desc">
            Explore <strong>{KARAOKE_CATALOG_1000.length.toLocaleString('pt-BR')} músicas de karaokê</strong> com filtro por estilo (Em Alta &amp; Hits, Gospel anos 80
            a hoje, Sertanejo, Pagode, Rock, K-Pop, Clássicos 90/2000 e MPB), playbacks de estúdio reais e
            5 jurados dançando no palco!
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
              <span>Explorar {KARAOKE_CATALOG_1000.length.toLocaleString('pt-BR')} Músicas</span>
            </button>
            <div className="hero-chip">
              <Sliders size={15} />
              <span>Tom (-6 a +6)</span>
            </div>
            <div className="hero-chip">
              <Sparkles size={15} />
              <span>5 Jurados + Memes</span>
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

      {/* Main Navigation Tabs */}
      <section className="gallery-controls">
        <div className="filter-tabs" role="tablist" aria-label="Filtrar galeria">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`tab-btn ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            Prontas ({songs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'online'}
            className={`tab-btn tab-online ${tab === 'online' ? 'active' : ''}`}
            onClick={() => setTab('online')}
          >
            <Globe size={14} />
            <span>Banco Online ({KARAOKE_CATALOG_1000.length})</span>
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

      {/* ==================== ONLINE MUSIC DATABASE (TOP 200 + FULL-SONG SEARCH) ==================== */}
      {tab === 'online' ? (
        <section className="online-db-section">
          <div className="online-search-card">
            <div className="online-search-head">
              <div>
                <h2 className="online-title">
                  <Zap size={18} /> Biblioteca Online — {KARAOKE_CATALOG_1000.length} Músicas Completas
                </h2>
                <p className="online-subtitle">
                  Playbacks de estúdio da versão original • Filtre por estilo musical, ordem
                  alfabética (A–Z) ou por artista e clique em Carregar mais (+200).
                </p>
              </div>
              <div className="sort-toggle-group">
                <button
                  type="button"
                  className={`btn btn-xs ${onlineSort === 'title' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => {
                    setOnlineSort('title');
                    setSelectedLetter('ALL');
                    setVisibleLimit(200);
                  }}
                >
                  <ArrowDownAZ size={14} />
                  <span>Ordem Alfabética (A–Z)</span>
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${onlineSort === 'artist' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => {
                    setOnlineSort('artist');
                    setSelectedLetter('ALL');
                    setVisibleLimit(200);
                  }}
                >
                  <Users size={14} />
                  <span>Por Artista</span>
                </button>
              </div>
            </div>

            <form className="online-search-form" onSubmit={handleOnlineFormSubmit}>
              <div className="online-search-input-wrap">
                <Search size={18} />
                <input
                  type="text"
                  placeholder={`Filtrar nas ${KARAOKE_CATALOG_1000.length.toLocaleString('pt-BR')} músicas (ex.: Zara Larsson, Laufey, Ella Langley, Gospel) ou Buscar Online...`}
                  value={onlineQuery}
                  onChange={(e) => {
                    setOnlineQuery(e.target.value);
                    setVisibleLimit(200);
                    if (!e.target.value.trim()) setCustomSearchResults(null);
                  }}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={onlineLoading || !onlineQuery.trim()}
              >
                {onlineLoading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
                <span>{onlineLoading ? 'Buscando...' : 'Buscar Online'}</span>
              </button>
              {customSearchResults !== null && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setCustomSearchResults(null);
                    setOnlineError(null);
                  }}
                >
                  Voltar às {KARAOKE_CATALOG_1000.length} músicas
                </button>
              )}
            </form>

            {/* Musical Style Filter Pills */}
            {customSearchResults === null && (
              <div className="style-filter-bar" aria-label="Filtrar por estilo musical">
                <span className="style-filter-label">
                  <Filter size={13} /> Estilo:
                </span>
                <div className="style-pills-scroll">
                  {MUSIC_STYLE_FILTERS.map((style) => (
                    <button
                      key={style}
                      type="button"
                      className={`style-pill ${selectedStyle === style ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedStyle(style);
                        setSelectedLetter('ALL');
                        setVisibleLimit(200);
                      }}
                    >
                      <span>{style}</span>
                      <span className="style-pill-count">{styleCounts[style] ?? 0}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Alphabet quick-jump strip */}
            {customSearchResults === null && (
              <div className="alphabet-bar" aria-label="Filtrar por letra inicial">
                <button
                  type="button"
                  className={`alpha-btn ${selectedLetter === 'ALL' ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedLetter('ALL');
                    setVisibleLimit(200);
                  }}
                >
                  Todas
                </button>
                {ALPHABET.map((letter) => (
                  <button
                    key={letter}
                    type="button"
                    className={`alpha-btn ${selectedLetter === letter ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedLetter(letter);
                      setVisibleLimit(200);
                    }}
                  >
                    {letter}
                  </button>
                ))}
              </div>
            )}

            {onlineError && <p className="error-text">{onlineError}</p>}
          </div>

          {/* Custom search results (FULL songs only!) */}
          {onlineLoading ? (
            <div className="empty-state">
              <Loader2 size={36} className="spin" />
              <h3>Buscando músicas completas sincronizadas...</h3>
              <p>Filtrando apenas faixas completas (sem previews de 30s).</p>
            </div>
          ) : customSearchResults !== null ? (
            <div className="song-grid">
              {customSearchResults.map((entry) => {
                const isFav = favoriteSet.has(entry.id);
                const audioBadge =
                  entry.audioMode === 'youtube_playback'
                    ? 'Playback Estúdio Original ✓'
                    : 'Áudio Completo • Audius';
                const audioBadgeCls = 'audio-badge-full';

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
                          Letra Completa ✓ {entry.firstLyricSec ? `• 1ª voz ${formatDuration(entry.firstLyricSec)}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="song-card-body">
                      <h3 className="song-card-title">{entry.title}</h3>
                      <p className="song-card-artist">{entry.artist}</p>

                      <div className="song-card-meta">
                        <span>
                          <Clock size={13} /> {formatDuration(entry.duration)}
                        </span>
                        <span>{entry.genre}</span>
                      </div>

                      <div className="song-card-footer">
                        <span className="song-card-cta">
                          <Sliders size={15} />
                          Escolher tom e cantar completa
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            /* 1,000-Song Karaoke Directory with +200 Load More pagination */
            <div className="top200-container">
              <div className="top200-summary-bar">
                <span>
                  Exibindo <strong>{displayedCatalog.length}</strong> de{' '}
                  <strong>{sortedCatalog.length}</strong> músicas completas
                  {selectedStyle !== 'Todos' ? ` (${selectedStyle})` : ''} •{' '}
                  {onlineSort === 'artist' ? 'por Artista' : 'Ordem Alfabética A–Z'}
                </span>
              </div>

              {sortedCatalog.length === 0 ? (
                <div className="empty-state">
                  <Music2 size={38} />
                  <h3>Nenhuma música bate com esse filtro</h3>
                  <p>
                    Clique em <strong>Buscar Online</strong> acima para procurar essa música no
                    banco completo de playbacks de estúdio!
                  </p>
                </div>
              ) : (
                <>
                  <div className="top200-list">
                    {displayedCatalog.map((item) => {
                      const isLoading = loadingTopId === item.id;
                      const best = bestScores[item.id];
                      const plays = playCounts[item.id] ?? 0;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="top200-row"
                          disabled={loadingTopId !== null}
                          onClick={() => void handleOpenTop200Song(item)}
                        >
                          <div className="top200-letter-tag">
                            {firstLetterOf(onlineSort === 'artist' ? item.artist : item.title)}
                          </div>

                          <div className="top200-main">
                            <strong className="top200-song-title">
                              {onlineSort === 'artist' ? item.artist : item.title}
                            </strong>
                            <span className="top200-song-sub">
                              {onlineSort === 'artist' ? item.title : item.artist} • {item.genre}
                            </span>
                          </div>

                          <div className="top200-meta">
                            <span className="top200-key-pill hide-mobile">
                              Tom {formatKeyShort(item.baseKeyIndex, item.mode)}
                            </span>
                            {plays > 0 && (
                              <span className="plays-badge">
                                <Flame size={11} /> {plays}x
                              </span>
                            )}
                            {best !== undefined && (
                              <span className="best-score-pill">{best}/100</span>
                            )}
                            <span className="top200-play-pill">
                              {isLoading ? (
                                <>
                                  <Loader2 size={14} className="spin" />
                                  <span>Abrindo...</span>
                                </>
                              ) : (
                                <>
                                  <Play size={13} />
                                  <span>Cantar</span>
                                </>
                              )}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {remainingCount > 0 && (
                    <div className="load-more-wrap">
                      <button
                        type="button"
                        className="btn btn-primary btn-lg load-more-btn"
                        onClick={() => setVisibleLimit((v) => v + 200)}
                      >
                        <PlusCircle size={18} />
                        <span>
                          Carregar mais (+{Math.min(200, remainingCount)} músicas) • faltam{' '}
                          {remainingCount}
                        </span>
                      </button>
                    </div>
                  )}
                </>
              )}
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
                : 'Tente outro termo de busca ou abra o Top 200 no Banco Online.'}
          </p>
          {tab === 'imported' && (
            <button type="button" className="btn btn-primary" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar minha primeira música</span>
            </button>
          )}
          {tab === 'favorites' && (
            <button type="button" className="btn btn-primary" onClick={() => setTab('online')}>
              <Globe size={16} />
              <span>Explorar Top 200 dos Karaokês</span>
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
                          ? 'Online Completa'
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
