import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { ReportedSongWatch, SyncFixNotification } from '../types/karaoke';

interface SyncNotificationsBellProps {
  notifications: SyncFixNotification[];
  pendingReports: ReportedSongWatch[];
  loadingNotificationId: string | null;
  onDismissNotification: (id: string) => void;
  onDismissAll: () => void;
  onRemovePendingReport: (songKey: string) => void;
  onSingFixedSong: (notif: SyncFixNotification) => void;
}

export function SyncNotificationsBell({
  notifications,
  pendingReports,
  loadingNotificationId,
  onDismissNotification,
  onDismissAll,
  onRemovePendingReport,
  onSingFixedSong,
}: SyncNotificationsBellProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const unreadCount = notifications.length;

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="notif-bell-wrap" ref={wrapperRef}>
      <button
        type="button"
        className={`notif-bell-btn ${unreadCount > 0 ? 'has-unread' : ''} ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={
          unreadCount > 0
            ? `Notificações: ${unreadCount} música(s) corrigida(s) pronta(s) para cantar`
            : 'Notificações de correção de músicas'
        }
        aria-expanded={open}
        title="Notificações de músicas corrigidas"
      >
        {unreadCount > 0 ? <BellRing size={17} /> : <Bell size={17} />}
        {unreadCount > 0 && (
          <span className="notif-bell-badge" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notif-popover"
          role="dialog"
          aria-label="Notificações de correção de sincronia"
        >
          <div className="notif-popover-header">
            <div className="notif-popover-title">
              <BellRing size={15} />
              <span>Avisos de Sincronia</span>
              {unreadCount > 0 && (
                <span className="notif-header-count">{unreadCount}</span>
              )}
            </div>
            <div className="notif-popover-header-right">
              {unreadCount > 1 && (
                <button
                  type="button"
                  className="notif-clear-all-btn"
                  onClick={onDismissAll}
                >
                  Limpar todas
                </button>
              )}
              <button
                type="button"
                className="notif-close-btn"
                onClick={() => setOpen(false)}
                aria-label="Fechar janela de notificações"
                title="Fechar"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="notif-popover-body">
            {notifications.length > 0 ? (
              <div className="notif-list">
                {notifications.map((notif) => {
                  const isLoading = loadingNotificationId === notif.id;
                  return (
                    <div
                      key={notif.id}
                      className={`notif-item ${notif.isPersonalReport ? 'is-personal' : ''}`}
                    >
                      <div className="notif-item-top">
                        <span className="notif-ready-pill">
                          <CheckCircle2 size={12} />
                          <span>
                            {notif.isPersonalReport
                              ? 'Sua música foi corrigida!'
                              : 'Música corrigida!'}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="notif-dismiss-btn"
                          onClick={() => onDismissNotification(notif.id)}
                          aria-label={`Fechar e remover notificação de ${notif.songTitle}`}
                          title="Fechar e sumir esta notificação"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      <div className="notif-item-content">
                        <strong className="notif-song-title">{notif.songTitle}</strong>
                        <span className="notif-song-artist">{notif.songArtist}</span>
                        <p className="notif-item-desc">
                          {notif.note
                            ? `${notif.note}. Pronta para você cantar!`
                            : 'A sincronia foi ajustada e já está pronta para cantar!'}
                        </p>
                      </div>

                      <div className="notif-item-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-xs notif-sing-btn"
                          disabled={Boolean(loadingNotificationId)}
                          onClick={() => {
                            onSingFixedSong(notif);
                            setOpen(false);
                          }}
                        >
                          {isLoading ? (
                            <>
                              <Loader2 size={13} className="spin" />
                              <span>Carregando...</span>
                            </>
                          ) : (
                            <>
                              <Play size={13} />
                              <span>Cantar agora</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="notif-empty">
                <Sparkles size={22} className="notif-empty-icon" />
                <strong>Nenhuma correção pendente de leitura</strong>
                <p>
                  Quando você alertar uma música fora de sincronia, avisaremos aqui neste sino
                  assim que ela estiver corrigida e pronta para cantar!
                </p>
              </div>
            )}

            {pendingReports.length > 0 && (
              <div className="notif-pending-section">
                <div className="notif-pending-header">
                  <Clock size={12} />
                  <span>Aguardando correção ({pendingReports.length})</span>
                </div>
                <div className="notif-pending-list">
                  {pendingReports.map((rep) => (
                    <div key={rep.songKey} className="notif-pending-row">
                      <div className="notif-pending-info">
                        <strong>{rep.songTitle}</strong>
                        <span>
                          {rep.songArtist}
                          {rep.issueNumber ? ` • #${rep.issueNumber}` : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="notif-dismiss-btn"
                        onClick={() => onRemovePendingReport(rep.songKey)}
                        aria-label={`Remover ${rep.songTitle} da lista de acompanhamento`}
                        title="Remover da lista"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
