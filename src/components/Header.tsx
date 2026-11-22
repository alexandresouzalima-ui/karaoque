import { Mic2, Upload, Sparkles } from 'lucide-react';

interface HeaderProps {
  onGoHome: () => void;
  onOpenImport: () => void;
  showImportButton: boolean;
}

export function Header({ onGoHome, onOpenImport, showImportButton }: HeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <button type="button" className="brand-btn" onClick={onGoHome}>
          <span className="brand-icon" aria-hidden="true">
            <Mic2 size={22} />
          </span>
          <span className="brand-text">
            <span className="brand-title">
              Kara<span className="brand-accent">Oque?</span>
            </span>
            <span className="brand-subtitle">Karaokê Online • Nota 0–100</span>
          </span>
        </button>

        <div className="header-actions">
          <div className="header-pill hide-mobile">
            <Sparkles size={14} />
            <span>Detecção YIN em tempo real</span>
          </div>
          {showImportButton && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar MP3 + LRC</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
