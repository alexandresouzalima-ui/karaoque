import { useCallback, useEffect, useState } from 'react';
import { SessionConfig, Song, SongResult } from './types/karaoke';
import { DEMO_SONGS } from './data/demoSongs';
import { Header } from './components/Header';
import { SongGallery } from './components/SongGallery';
import { SongSetupModal } from './components/SongSetupModal';
import { ImportSongModal } from './components/ImportSongModal';
import { MicTestModal } from './components/MicTestModal';
import { KaraokeStage } from './components/KaraokeStage';
import { ResultsScreen } from './components/ResultsScreen';

type AppView = 'gallery' | 'stage' | 'results';

const BEST_SCORES_KEY = 'karaoque_best_scores_v1';

function loadBestScores(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BEST_SCORES_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

export function App() {
  const [importedSongs, setImportedSongs] = useState<Song[]>([]);
  const [bestScores, setBestScores] = useState<Record<string, number>>(loadBestScores);

  const [view, setView] = useState<AppView>('gallery');
  const [setupSong, setSetupSong] = useState<Song | null>(null);
  const [setupInitialShift, setSetupInitialShift] = useState(0);
  const [importOpen, setImportOpen] = useState(false);

  // Microphone test & device selection state
  const [micTestOpen, setMicTestOpen] = useState(false);
  const [selectedMicDeviceId, setSelectedMicDeviceId] = useState<string | undefined>(undefined);
  const [micVerified, setMicVerified] = useState(false);

  const [activeSession, setActiveSession] = useState<SessionConfig | null>(null);
  const [lastResult, setLastResult] = useState<SongResult | null>(null);

  const allSongs = [...importedSongs, ...DEMO_SONGS];

  useEffect(() => {
    try {
      localStorage.setItem(BEST_SCORES_KEY, JSON.stringify(bestScores));
    } catch {
      // ignore storage quota errors
    }
  }, [bestScores]);

  const handleSelectSong = useCallback((song: Song) => {
    setSetupInitialShift(0);
    setSetupSong(song);
  }, []);

  const handleStartSession = useCallback((config: SessionConfig) => {
    setSetupSong(null);
    setActiveSession(config);
    setView('stage');
  }, []);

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

  const handleSongImported = useCallback((newSong: Song) => {
    setImportedSongs((prev) => [newSong, ...prev]);
    setImportOpen(false);
    setSetupInitialShift(0);
    setSetupSong(newSong);
  }, []);

  const handleDeleteImported = useCallback((songId: string) => {
    setImportedSongs((prev) => {
      const target = prev.find((s) => s.id === songId);
      if (target?.audioUrl) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter((s) => s.id !== songId);
    });
  }, []);

  const handleGoHome = useCallback(() => {
    setActiveSession(null);
    setView('gallery');
  }, []);

  const handleReplay = useCallback(() => {
    if (!activeSession) return;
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
          micVerified={micVerified}
          showImportButton={view === 'gallery'}
        />
      )}

      {view === 'gallery' && (
        <SongGallery
          songs={allSongs}
          bestScores={bestScores}
          micVerified={micVerified}
          onSelectSong={handleSelectSong}
          onOpenImport={() => setImportOpen(true)}
          onOpenMicTest={() => setMicTestOpen(true)}
          onDeleteImported={handleDeleteImported}
        />
      )}

      {view === 'stage' && activeSession && (
        <KaraokeStage
          key={`${activeSession.song.id}-${activeSession.semitoneShift}-${Date.now()}`}
          config={activeSession}
          onExit={handleGoHome}
          onFinish={handleFinishSession}
        />
      )}

      {view === 'results' && lastResult && (
        <ResultsScreen
          result={lastResult}
          bestScore={bestScores[lastResult.song.id] ?? lastResult.snapshot.score}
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
    </div>
  );
}

export default App;
