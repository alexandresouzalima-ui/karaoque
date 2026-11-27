import { useCallback, useEffect, useMemo, useState } from 'react';
import { RankingEntry, SessionConfig, Song, SongResult } from './types/karaoke';
import { DEMO_SONGS } from './data/demoSongs';
import { getScoreRank } from './audio/scoringEngine';
import {
  loadBestScores,
  loadFavoriteIds,
  loadLyricDelays,
  loadPlayCounts,
  loadRanking,
  loadSavedOnlineSongs,
  saveBestScores,
  saveFavoriteIds,
  saveLyricDelays,
  saveOnlineSongs,
  savePlayCounts,
  saveRanking,
} from './utils/storage';
import { Header } from './components/Header';
import { SongGallery } from './components/SongGallery';
import { SongSetupModal } from './components/SongSetupModal';
import { ImportSongModal } from './components/ImportSongModal';
import { MicTestModal } from './components/MicTestModal';
import { RankingModal } from './components/RankingModal';
import { KaraokeStage } from './components/KaraokeStage';
import { ResultsScreen } from './components/ResultsScreen';

type AppView = 'gallery' | 'stage' | 'results';

export function App() {
  const [importedSongs, setImportedSongs] = useState<Song[]>([]);
  const [savedOnlineSongs, setSavedOnlineSongs] = useState<Song[]>(loadSavedOnlineSongs);
  const [bestScores, setBestScores] = useState<Record<string, number>>(loadBestScores);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(loadFavoriteIds);
  const [playCounts, setPlayCounts] = useState<Record<string, number>>(loadPlayCounts);
  const [ranking, setRanking] = useState<RankingEntry[]>(loadRanking);
  const [lyricDelays, setLyricDelays] = useState<Record<string, number>>(loadLyricDelays);

  const [view, setView] = useState<AppView>('gallery');
  const [setupSong, setSetupSong] = useState<Song | null>(null);
  const [setupInitialShift, setSetupInitialShift] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [rankingOpen, setRankingOpen] = useState(false);

  // Microphone test & device selection state
  const [micTestOpen, setMicTestOpen] = useState(false);
  const [selectedMicDeviceId, setSelectedMicDeviceId] = useState<string | undefined>(undefined);
  const [micVerified, setMicVerified] = useState(false);

  const [activeSession, setActiveSession] = useState<SessionConfig | null>(null);
  const [lastResult, setLastResult] = useState<SongResult | null>(null);

  const allSongs = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of [...importedSongs, ...savedOnlineSongs, ...DEMO_SONGS]) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return [...map.values()];
  }, [importedSongs, savedOnlineSongs]);

  useEffect(() => {
    saveBestScores(bestScores);
  }, [bestScores]);

  useEffect(() => {
    saveFavoriteIds(favoriteIds);
  }, [favoriteIds]);

  useEffect(() => {
    savePlayCounts(playCounts);
  }, [playCounts]);

  useEffect(() => {
    saveRanking(ranking);
  }, [ranking]);

  useEffect(() => {
    saveOnlineSongs(savedOnlineSongs);
  }, [savedOnlineSongs]);

  useEffect(() => {
    saveLyricDelays(lyricDelays);
  }, [lyricDelays]);

  const handleSaveLyricDelay = useCallback((songId: string, delaySec: number) => {
    setLyricDelays((prev) => ({ ...prev, [songId]: delaySec }));
  }, []);

  const ensureOnlineSongSaved = useCallback((song: Song) => {
    if (song.source !== 'online') return;
    setSavedOnlineSongs((prev) => {
      if (prev.some((s) => s.id === song.id)) return prev;
      return [song, ...prev].slice(0, 40);
    });
  }, []);

  const handleToggleFavorite = useCallback(
    (song: Song) => {
      ensureOnlineSongSaved(song);
      setFavoriteIds((prev) =>
        prev.includes(song.id) ? prev.filter((id) => id !== song.id) : [song.id, ...prev],
      );
    },
    [ensureOnlineSongSaved],
  );

  const handleSelectSong = useCallback((song: Song) => {
    setSetupInitialShift(0);
    setSetupSong(song);
  }, []);

  const handleStartSession = useCallback(
    (config: SessionConfig) => {
      ensureOnlineSongSaved(config.song);
      setPlayCounts((prev) => ({
        ...prev,
        [config.song.id]: (prev[config.song.id] ?? 0) + 1,
      }));
      setSetupSong(null);
      setActiveSession(config);
      setView('stage');
    },
    [ensureOnlineSongSaved],
  );

  const handleFinishSession = useCallback((result: SongResult) => {
    setLastResult(result);
    setBestScores((prev) => {
      const currentBest = prev[result.song.id] ?? -1;
      if (result.snapshot.score > currentBest) {
        return { ...prev, [result.song.id]: result.snapshot.score };
      }
      return prev;
    });
    setView('results');
  }, []);

  const handleSaveRanking = useCallback(
    (playerName: string): string => {
      const id = `rank-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (!lastResult) return id;
      const rank = getScoreRank(lastResult.snapshot.score);
      const entry: RankingEntry = {
        id,
        playerName,
        songId: lastResult.song.id,
        songTitle: lastResult.song.title,
        artist: lastResult.song.artist,
        score: lastResult.snapshot.score,
        grade: rank.grade,
        semitoneShift: lastResult.semitoneShift,
        createdAt: Date.now(),
      };
      setRanking((prev) => [entry, ...prev].slice(0, 100));
      return id;
    },
    [lastResult],
  );

  const handleSongImported = useCallback((newSong: Song) => {
    setImportedSongs((prev) => [newSong, ...prev]);
    setImportOpen(false);
    setSetupInitialShift(0);
    setSetupSong(newSong);
  }, []);

  const handleDeleteSong = useCallback((songId: string) => {
    setImportedSongs((prev) => {
      const target = prev.find((s) => s.id === songId);
      if (target?.audioUrl) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter((s) => s.id !== songId);
    });
    setSavedOnlineSongs((prev) => prev.filter((s) => s.id !== songId));
    setFavoriteIds((prev) => prev.filter((id) => id !== songId));
  }, []);

  const handleGoHome = useCallback(() => {
    setActiveSession(null);
    setView('gallery');
  }, []);

  const handleReplay = useCallback(() => {
    if (!activeSession) return;
    setPlayCounts((prev) => ({
      ...prev,
      [activeSession.song.id]: (prev[activeSession.song.id] ?? 0) + 1,
    }));
    setActiveSession({ ...activeSession, micDeviceId: selectedMicDeviceId });
    setView('stage');
  }, [activeSession, selectedMicDeviceId]);

  const handleChangeKeyFromResults = useCallback(() => {
    if (!lastResult) return;
    setView('gallery');
    setSetupInitialShift(lastResult.semitoneShift);
    setSetupSong(lastResult.song);
  }, [lastResult]);

  const handleMicVerified = useCallback(() => {
    setMicVerified(true);
  }, []);

  return (
    <div className="app-shell">
      {view !== 'stage' && (
        <Header
          onGoHome={handleGoHome}
          onOpenImport={() => setImportOpen(true)}
          onOpenMicTest={() => setMicTestOpen(true)}
          onOpenRanking={() => setRankingOpen(true)}
          rankingCount={ranking.length}
          micVerified={micVerified}
          showImportButton={view === 'gallery'}
        />
      )}

      {view === 'gallery' && (
        <SongGallery
          songs={allSongs}
          bestScores={bestScores}
          favoriteIds={favoriteIds}
          playCounts={playCounts}
          micVerified={micVerified}
          onSelectSong={handleSelectSong}
          onToggleFavorite={handleToggleFavorite}
          onOpenImport={() => setImportOpen(true)}
          onOpenMicTest={() => setMicTestOpen(true)}
          onDeleteSong={handleDeleteSong}
        />
      )}

      {view === 'stage' && activeSession && (
        <KaraokeStage
          key={`${activeSession.song.id}-${activeSession.semitoneShift}-${Date.now()}`}
          config={activeSession}
          initialLyricDelay={lyricDelays[activeSession.song.id] ?? 0}
          onSaveLyricDelay={handleSaveLyricDelay}
          onExit={handleGoHome}
          onFinish={handleFinishSession}
        />
      )}

      {view === 'results' && lastResult && (
        <ResultsScreen
          result={lastResult}
          bestScore={bestScores[lastResult.song.id] ?? lastResult.snapshot.score}
          ranking={ranking}
          onSaveRanking={handleSaveRanking}
          onReplay={handleReplay}
          onChangeKey={handleChangeKeyFromResults}
          onBackToGallery={handleGoHome}
        />
      )}

      {setupSong && !micTestOpen && (
        <SongSetupModal
          song={setupSong}
          initialShift={setupInitialShift}
          selectedMicDeviceId={selectedMicDeviceId}
          lyricDelaySec={lyricDelays[setupSong.id] ?? 0}
          onChangeLyricDelay={(delay) => handleSaveLyricDelay(setupSong.id, delay)}
          onOpenFullMicTest={() => setMicTestOpen(true)}
          onClose={() => setSetupSong(null)}
          onStart={handleStartSession}
        />
      )}

      {importOpen && (
        <ImportSongModal
          onClose={() => setImportOpen(false)}
          onImported={handleSongImported}
        />
      )}

      {micTestOpen && (
        <MicTestModal
          selectedDeviceId={selectedMicDeviceId}
          onSelectDevice={setSelectedMicDeviceId}
          onVerified={handleMicVerified}
          onClose={() => setMicTestOpen(false)}
        />
      )}

      {rankingOpen && (
        <RankingModal
          entries={ranking}
          onClearAll={() => setRanking([])}
          onClose={() => setRankingOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
