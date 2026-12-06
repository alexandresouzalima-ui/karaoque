import { Upload, Mic, CheckCircle2, Trophy, SlidersHorizontal } from 'lucide-react';
import { ReportedSongWatch, SyncFixNotification } from '../types/karaoke';
import { SyncNotificationsBell } from './SyncNotificationsBell';

interface HeaderProps {
  onGoHome: () => void;
  onOpenImport: () => void;
  onOpenMicTest: () => void;
  onOpenRanking: () => void;
  onOpenSettings: () => void;
  isSettingsActive: boolean;
  rankingCount: number;
  micVerified: boolean;
  showImportButton: boolean;
  syncNotifications: SyncFixNotification[];
  pendingSyncReports: ReportedSongWatch[];
  loadingNotificationId: string | null;
  onDismissSyncNotification: (id: string) => void;
  onDismissAllSyncNotifications: () => void;
  onRemovePendingReport: (songKey: string) => void;
  onSingFixedSong: (notif: SyncFixNotification) => void;
}

export function Header({
  onGoHome,
  onOpenImport,
  onOpenMicTest,
  onOpenRanking,
  onOpenSettings,
  isSettingsActive,
  rankingCount,
  micVerified,
  showImportButton,
  syncNotifications,
  pendingSyncReports,
  loadingNotificationId,
  onDismissSyncNotification,
  onDismissAllSyncNotifications,
  onRemovePendingReport,
  onSingFixedSong,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <button type="button" className="brand-btn" onClick={onGoHome}>
          <span className="brand-icon" aria-hidden="true">
            <img
              src={`${import.meta.env.BASE_URL}icons/logo-96.png`}
              alt=""
              className="brand-logo-img"
            />
          </span>
          <span className="brand-text">
            <span className="brand-title">
              Kara<span className="brand-accent">Oque?</span>
            </span>
            <span className="brand-subtitle">Karaokê Online • Nota 0–100</span>
          </span>
        </button>

        <div className="header-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenRanking}>
            <Trophy size={15} />
            <span>Ranking{rankingCount > 0 ? ` (${rankingCount})` : ''}</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm hide-mobile ${isSettingsActive ? 'btn-primary' : 'btn-ghost'}`}
            onClick={onOpenSettings}
          >
            <SlidersHorizontal size={15} />
            <span>Áudio & Padrões</span>
          </button>

          <button
            type="button"
            className={`btn btn-sm ${micVerified ? 'btn-verified' : 'btn-secondary'}`}
            onClick={onOpenMicTest}
          >
            {micVerified ? <CheckCircle2 size={15} /> : <Mic size={15} />}
            <span className="hide-mobile">
              {micVerified ? 'Microfone OK' : 'Testar Microfone'}
            </span>
          </button>

          {showImportButton && (
            <button type="button" className="btn btn-ghost btn-sm hide-mobile" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar MP3 + LRC</span>
            </button>
          )}

          <SyncNotificationsBell
            notifications={syncNotifications}
            pendingReports={pendingSyncReports}
            loadingNotificationId={loadingNotificationId}
            onDismissNotification={onDismissSyncNotification}
            onDismissAll={onDismissAllSyncNotifications}
            onRemovePendingReport={onRemovePendingReport}
            onSingFixedSong={onSingFixedSong}
          />
        </div>
      </div>
    </header>
  );
}
