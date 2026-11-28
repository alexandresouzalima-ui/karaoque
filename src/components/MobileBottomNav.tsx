import { ListMusic, Mic2, SlidersHorizontal } from 'lucide-react';

export type MobileTab = 'list' | 'sing' | 'settings';

interface MobileBottomNavProps {
  activeTab: MobileTab;
  hasActiveSong: boolean;
  micVerified: boolean;
  onSelectTab: (tab: MobileTab) => void;
}

export function MobileBottomNav({
  activeTab,
  hasActiveSong,
  micVerified,
  onSelectTab,
}: MobileBottomNavProps) {
  return (
    <nav className="mobile-bottom-nav" aria-label="Menu principal mobile">
      <button
        type="button"
        className={`mobile-nav-item ${activeTab === 'list' ? 'active' : ''}`}
        onClick={() => onSelectTab('list')}
      >
        <ListMusic size={22} />
        <span>Lista</span>
      </button>

      <button
        type="button"
        className={`mobile-nav-mic-btn ${activeTab === 'sing' ? 'active' : ''} ${
          hasActiveSong ? 'has-song' : ''
        }`}
        onClick={() => onSelectTab('sing')}
        aria-label="Ir para o palco cantar"
      >
        <span className="mobile-mic-orb">
          <Mic2 size={26} />
        </span>
        <span className="mobile-mic-label">Cantar</span>
      </button>

      <button
        type="button"
        className={`mobile-nav-item ${activeTab === 'settings' ? 'active' : ''}`}
        onClick={() => onSelectTab('settings')}
      >
        <span className="mobile-nav-icon-wrap">
          <SlidersHorizontal size={22} />
          {micVerified && <span className="mobile-verified-dot" aria-hidden="true" />}
        </span>
        <span>Áudio & Config</span>
      </button>
    </nav>
  );
}
