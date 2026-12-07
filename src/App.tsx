import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListMusic, Mic2, Play } from 'lucide-react';
import {
  PlaybackDefaults,
  RankingEntry,
  ReportedSongWatch,
  SessionConfig,
  Song,
  SongResult,
  SyncFixNotification,
} from './types/karaoke';
import { DEMO_SONGS } from './data/demoSongs';
import { KARAOKE_CATALOG_1000 } from './data/top200Karaoke';
import {
  getActiveSyncOverrides,
  normalizeOverrideKey,
  refreshLiveSyncOverrides,
  SongSyncOverride,
  SYNC_OVERRIDES_UPDATED_EVENT,
} from './data/songSyncOverrides';
import {
  loadSongFromTop200Item,
  onlineEntryToSong,
  searchOnlineCatalog,
} from './services/musicDatabase';
import { getScoreRank } from './audio/scoringEngine';
import {
  checkMicrophonePermission,
  setKeepWarmMicStream,
} from './audio/pitchDetector';
import { preloadYouTubeIframeApi } from './audio/youtubePlayer';
import {
  loadBestScores,
  loadDismissedNotificationIds,
  loadFavoriteIds,
  loadLyricDelays,
  loadPlayCounts,
  loadPlaybackDefaults,
  loadRanking,
  loadReportedSongs,
  loadSavedOnlineSongs,
  saveBestScores,
  saveDismissedNotificationIds,
  saveFavoriteIds,
  saveLyricDelays,
  saveOnlineSongs,
  savePlaybackDefaults,
  savePlayCounts,
  saveRanking,
  saveReportedSongs,
  SYNC_REPORTS_UPDATED_EVENT,
} from './utils/storage';
import { Header } from './components/Header';
import { SongGallery } from './components/SongGallery';
import { SongSetupModal } from './components/SongSetupModal';
import { ImportSongModal } from './components/ImportSongModal';
import { MicTestModal } from './components/MicTestModal';
import { RankingModal } from './components/RankingModal';
import { AudioSettingsView } from './components/AudioSettingsView';
import { MobileBottomNav, MobileTab } from './components/MobileBottomNav';
import { KaraokeStage } from './components/KaraokeStage';
import { ResultsScreen } from './components/ResultsScreen';

type AppView = 'gallery' | 'stage' | 'results' | 'settings' | 'sing_empty';

export function App() {
  const [importedSongs, setImportedSongs] = useState<Song[]>([]);
  const [savedOnlineSongs, setSavedOnlineSongs] = useState<Song[]>(loadSavedOnlineSongs);
  const [bestScores, setBestScores] = useState<Record<string, number>>(loadBestScores);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(loadFavoriteIds);
  const [playCounts, setPlayCounts] = useState<Record<string, number>>(loadPlayCounts);
  const [ranking, setRanking] = useState<RankingEntry[]>(loadRanking);
  const [lyricDelays, setLyricDelays] = useState<Record<string, number>>(loadLyricDelays);
  const [playbackDefaults, setPlaybackDefaults] = useState<PlaybackDefaults>(loadPlaybackDefaults);
  const [reportedSongs, setReportedSongs] = useState<ReportedSongWatch[]>(loadReportedSongs);
  const [liveOverrides, setLiveOverrides] = useState<Record<string, SongSyncOverride>>(
    getActiveSyncOverrides,
  );
  const [dismissedNotifIds, setDismissedNotifIds] = useState<string[]>(
    loadDismissedNotificationIds,
  );
  const [loadingNotifId, setLoadingNotifId] = useState<string | null>(null);

  const [view, setView] = useState<AppView>('gallery');
  const [setupSong, setSetupSong] = useState<Song | null>(null);
  const [setupInitialShift, setSetupInitialShift] = useState<number | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);
  const [rankingOpen, setRankingOpen] = useState(false);

  const [micTestOpen, setMicTestOpen] = useState(false);
  const [micVerified, setMicVerified] = useState<boolean>(() => playbackDefaults.micApproved);

  const [activeSession, setActiveSession] = useState<SessionConfig | null>(null);
  const [stageLaunchId, setStageLaunchId] = useState(0);
  const [lastResult, setLastResult] = useState<SongResult | null>(null);

  const allSongs = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of [...importedSongs, ...savedOnlineSongs, ...DEMO_SONGS]) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return [...map.values()];
  }, [importedSongs, savedOnlineSongs]);

  useEffect(() => saveBestScores(bestScores), [bestScores]);
  useEffect(() => saveFavoriteIds(favoriteIds), [favoriteIds]);
  useEffect(() => savePlayCounts(playCounts), [playCounts]);
  useEffect(() => saveRanking(ranking), [ranking]);
  useEffect(() => saveOnlineSongs(savedOnlineSongs), [savedOnlineSongs]);
  useEffect(() => saveLyricDelays(lyricDelays), [lyricDelays]);
  useEffect(() => savePlaybackDefaults(playbackDefaults), [playbackDefaults]);
  useEffect(() => saveReportedSongs(reportedSongs), [reportedSongs]);
  useEffect(() => saveDismissedNotificationIds(dismissedNotifIds), [dismissedNotifIds]);

  // Stay synced whenever SyncReportModal registers a newly reported song anywhere in the app
  useEffect(() => {
    let followUpTimer: number | null = null;
    const onReportsUpdated = () => {
      setReportedSongs(loadReportedSongs());
      // Auto-sync GitHub Action typically finishes and auto-merges in ~18-25s; check right after!
      if (followUpTimer !== null) window.clearTimeout(followUpTimer);
      followUpTimer = window.setTimeout(() => {
        void refreshLiveSyncOverrides();
      }, 22000);
    };
    const onOverridesUpdated = () => setLiveOverrides({ ...getActiveSyncOverrides() });
    const onFocus = () => void refreshLiveSyncOverrides();

    window.addEventListener(SYNC_REPORTS_UPDATED_EVENT, onReportsUpdated);
    window.addEventListener(SYNC_OVERRIDES_UPDATED_EVENT, onOverridesUpdated);
    window.addEventListener('focus', onFocus);
    void refreshLiveSyncOverrides();

    return () => {
      if (followUpTimer !== null) window.clearTimeout(followUpTimer);
      window.removeEventListener(SYNC_REPORTS_UPDATED_EVENT, onReportsUpdated);
      window.removeEventListener(SYNC_OVERRIDES_UPDATED_EVENT, onOverridesUpdated);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Build active "ready to sing" notifications from verified overrides + user's reported songs
  const { syncNotifications, pendingSyncReports } = useMemo(() => {
    const dismissedSet = new Set(dismissedNotifIds);
    const catalogByKey = new Map(
      KARAOKE_CATALOG_1000.map((item) => [normalizeOverrideKey(item.title, item.artist), item]),
    );
    const catalogById = new Map(KARAOKE_CATALOG_1000.map((item) => [item.id, item]));
    const reportedByKey = new Map(reportedSongs.map((r) => [r.songKey, r]));
    const reportedById = new Map(reportedSongs.map((r) => [r.songId, r]));

    const ready: SyncFixNotification[] = [];
    const fixedKeys = new Set<string>();
    const fixedIds = new Set<string>();

    for (const [overrideKey, override] of Object.entries(liveOverrides)) {
      if (!override) continue;
      const personalMatch = reportedByKey.get(overrideKey) ?? reportedById.get(overrideKey);
      const catalogMatch = catalogByKey.get(overrideKey) ?? catalogById.get(overrideKey);
      const canonicalKey = catalogMatch
        ? normalizeOverrideKey(catalogMatch.title, catalogMatch.artist)
        : personalMatch?.songKey ?? overrideKey;

      fixedKeys.add(canonicalKey);
      fixedKeys.add(overrideKey);
      if (catalogMatch) fixedIds.add(catalogMatch.id);
      if (personalMatch) fixedIds.add(personalMatch.songId);

      // Show notification if user reported this song OR if it's a verified fix
      if (!personalMatch && !override.verified) continue;

      const notifId = `${overrideKey}::${override.updatedAt ?? override.issueNumber ?? 'v1'}`;
      if (dismissedSet.has(notifId)) continue;

      const parts = overrideKey.split('::');
      const fallbackTitle = parts[0]
        ? parts[0].replace(/\b\w/g, (ch) => ch.toUpperCase())
        : 'Música corrigida';
      const fallbackArtist = parts[1]
        ? parts[1].replace(/\b\w/g, (ch) => ch.toUpperCase())
        : 'Catálogo KaraOque?';

      ready.push({
        id: notifId,
        songId: personalMatch?.songId ?? catalogMatch?.id ?? overrideKey,
        songKey: canonicalKey,
        songTitle:
          personalMatch?.songTitle ?? override.songTitle ?? catalogMatch?.title ?? fallbackTitle,
        songArtist:
          personalMatch?.songArtist ?? override.songArtist ?? catalogMatch?.artist ?? fallbackArtist,
        note: override.note,
        issueNumber: override.issueNumber ?? personalMatch?.issueNumber,
        updatedAt: override.updatedAt,
        isPersonalReport: Boolean(personalMatch),
      });
    }

    // Prioritize songs reported by this user first, then newest fixes
    ready.sort((a, b) => {
      if (a.isPersonalReport !== b.isPersonalReport) {
        return a.isPersonalReport ? -1 : 1;
      }
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    });

    const pending = reportedSongs.filter(
      (rep) => !fixedKeys.has(rep.songKey) && !fixedIds.has(rep.songId),
    );

    return { syncNotifications: ready, pendingSyncReports: pending };
  }, [dismissedNotifIds, liveOverrides, reportedSongs]);

  // While the user has pending sync reports, poll /api/sync-overrides every 20s for instant 🔔 delivery
  useEffect(() => {
    if (pendingSyncReports.length === 0) return;
    const id = window.setInterval(() => {
      void refreshLiveSyncOverrides();
    }, 20000);
    return () => window.clearInterval(id);
  }, [pendingSyncReports.length]);

  // Keep warm mic stream synced with user's default setting
  useEffect(() => {
    setKeepWarmMicStream(playbackDefaults.autoApproveMic);
  }, [playbackDefaults.autoApproveMic]);

  // Preload YouTube IFrame API & detect already-granted browser mic permission on boot
  useEffect(() => {
    preloadYouTubeIframeApi();
    void checkMicrophonePermission().then((state) => {
      if (state === 'granted') {
        setMicVerified(true);
        setPlaybackDefaults((prev) => (prev.micApproved ? prev : { ...prev, micApproved: true }));
      }
    });
  }, []);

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
    setSetupInitialShift(undefined);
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
      setStageLaunchId((id) => id + 1);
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
    setSetupInitialShift(undefined);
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
    setView('gallery');
  }, []);

  const handleReplay = useCallback(() => {
    if (!activeSession) return;
    setPlayCounts((prev) => ({
      ...prev,
      [activeSession.song.id]: (prev[activeSession.song.id] ?? 0) + 1,
    }));
    setActiveSession({
      ...activeSession,
      micDeviceId: playbackDefaults.micDeviceId,
      countdownSeconds: playbackDefaults.countdownSeconds,
    });
    setStageLaunchId((id) => id + 1);
    setView('stage');
  }, [activeSession, playbackDefaults.countdownSeconds, playbackDefaults.micDeviceId]);

  const handleChangeKeyFromResults = useCallback(() => {
    if (!lastResult) return;
    setView('gallery');
    setSetupInitialShift(lastResult.semitoneShift);
    setSetupSong(lastResult.song);
  }, [lastResult]);

  const handleMicVerified = useCallback(() => {
    setMicVerified(true);
    setPlaybackDefaults((prev) => (prev.micApproved ? prev : { ...prev, micApproved: true }));
  }, []);

  const handleSelectMicDevice = useCallback((deviceId: string | undefined) => {
    setPlaybackDefaults((prev) => ({ ...prev, micDeviceId: deviceId }));
  }, []);

  const handleDismissSyncNotification = useCallback((id: string) => {
    setDismissedNotifIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const handleDismissAllSyncNotifications = useCallback(() => {
    setDismissedNotifIds((prev) => {
      const next = new Set(prev);
      for (const n of syncNotifications) next.add(n.id);
      return [...next];
    });
  }, [syncNotifications]);

  const handleRemovePendingReport = useCallback((songKey: string) => {
    setReportedSongs((prev) => prev.filter((r) => r.songKey !== songKey));
  }, []);

  const handleSingFixedSong = useCallback(async (notif: SyncFixNotification) => {
    setLoadingNotifId(notif.id);
    try {
      // Clear any stale local delay or cached pre-fix version so the corrected sync applies cleanly
      setLyricDelays((prev) => {
        if (!(notif.songId in prev)) return prev;
        const copy = { ...prev };
        delete copy[notif.songId];
        return copy;
      });
      setSavedOnlineSongs((prev) => prev.filter((s) => s.id !== notif.songId));

      const catalogItem =
        KARAOKE_CATALOG_1000.find((item) => item.id === notif.songId) ??
        KARAOKE_CATALOG_1000.find(
          (item) => normalizeOverrideKey(item.title, item.artist) === notif.songKey,
        );

      let loadedSong: Song | null = null;
      if (catalogItem) {
        loadedSong = await loadSongFromTop200Item(catalogItem);
      } else {
        const results = await searchOnlineCatalog(`${notif.songTitle} ${notif.songArtist}`);
        if (results.length > 0) {
          loadedSong = onlineEntryToSong(results[0]);
        }
      }

      if (loadedSong) {
        setSetupInitialShift(undefined);
        setSetupSong(loadedSong);
        setView('gallery');
      }
    } finally {
      setLoadingNotifId(null);
    }
  }, []);

  // Mobile Bottom Nav 3-tab routing: Lista | 🎤 Cantar (centro) | Áudio & Config (direita)
  const activeMobileTab: MobileTab =
    view === 'settings'
      ? 'settings'
      : view === 'stage' || view === 'results' || view === 'sing_empty'
        ? 'sing'
        : 'list';

  const handleSelectMobileTab = useCallback(
    (tab: MobileTab) => {
      setSetupSong(null);
      if (tab === 'list') {
        setView('gallery');
        return;
      }
      if (tab === 'settings') {
        setView('settings');
        return;
      }
      // Central Microphone tab -> go to active stage or ready-to-sing view!
      if (activeSession) {
        setStageLaunchId((id) => id + 1);
        setView('stage');
      } else if (lastResult) {
        setSetupSong(lastResult.song);
        setView('gallery');
      } else {
        setView('sing_empty');
      }
    },
    [activeSession, lastResult],
  );

  return (
    <div className="app-shell">
      {view !== 'stage' && (
        <Header
          onGoHome={handleGoHome}
          onOpenImport={() => setImportOpen(true)}
          onOpenMicTest={() => setMicTestOpen(true)}
          onOpenRanking={() => setRankingOpen(true)}
          onOpenSettings={() => setView('settings')}
          isSettingsActive={view === 'settings'}
          rankingCount={ranking.length}
          micVerified={micVerified}
          showImportButton={view === 'gallery'}
          syncNotifications={syncNotifications}
          pendingSyncReports={pendingSyncReports}
          loadingNotificationId={loadingNotifId}
          onDismissSyncNotification={handleDismissSyncNotification}
          onDismissAllSyncNotifications={handleDismissAllSyncNotifications}
          onRemovePendingReport={handleRemovePendingReport}
          onSingFixedSong={(notif) => void handleSingFixedSong(notif)}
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

      {view === 'sing_empty' && (
        <main className="sing-empty-page">
          <div className="sing-empty-card">
            <div className="sing-empty-orb">
              <Mic2 size={38} />
            </div>
            <h2>Palco Pronto para Cantar!</h2>
            <p>
              Selecione qualquer música na aba <strong>Lista</strong> e ela abre direto aqui no
              menu central do microfone para você cantar com os 5 jurados!
            </p>
            <div className="sing-empty-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => setView('gallery')}
              >
                <ListMusic size={18} />
                <span>Escolher Música na Lista</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleSelectSong(DEMO_SONGS[0])}
              >
                <Play size={16} />
                <span>Teste Rápido ({DEMO_SONGS[0].title})</span>
              </button>
            </div>
          </div>
        </main>
      )}

      {view === 'stage' && activeSession && (
        <KaraokeStage
          key={`${activeSession.song.id}-${activeSession.semitoneShift}-${stageLaunchId}`}
          config={activeSession}
          initialLyricDelay={
            lyricDelays[activeSession.song.id] ?? activeSession.song.defaultLyricDelaySec ?? 0
          }
          onSaveLyricDelay={handleSaveLyricDelay}
          onMicApproved={handleMicVerified}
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

      {view === 'settings' && (
        <AudioSettingsView
          defaults={playbackDefaults}
          micVerified={micVerified}
          rankingCount={ranking.length}
          onUpdateDefaults={setPlaybackDefaults}
          onMicApproved={handleMicVerified}
          onOpenMicTest={() => setMicTestOpen(true)}
          onOpenRanking={() => setRankingOpen(true)}
          onOpenImport={() => setImportOpen(true)}
        />
      )}

      {/* Mobile Bottom Navigation Bar: Lista | 🎤 Cantar (centro) | Áudio & Config (direita) */}
      <MobileBottomNav
        activeTab={activeMobileTab}
        hasActiveSong={Boolean(activeSession)}
        micVerified={micVerified}
        onSelectTab={handleSelectMobileTab}
      />

      {setupSong && !micTestOpen && (
        <SongSetupModal
          song={setupSong}
          initialShift={setupInitialShift}
          selectedMicDeviceId={playbackDefaults.micDeviceId}
          playbackDefaults={playbackDefaults}
          lyricDelaySec={lyricDelays[setupSong.id] ?? setupSong.defaultLyricDelaySec ?? 0}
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
          selectedDeviceId={playbackDefaults.micDeviceId}
          onSelectDevice={handleSelectMicDevice}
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
