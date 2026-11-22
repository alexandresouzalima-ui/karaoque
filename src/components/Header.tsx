import { Mic2, Upload, Mic, CheckCircle2 } from 'lucide-react';

interface HeaderProps {
  onGoHome: () => void;
  onOpenImport: () => void;
  onOpenMicTest: () => void;
  micVerified: boolean;
  showImportButton: boolean;
}

export function Header({
  onGoHome,
  onOpenImport,
  onOpenMicTest,
  micVerified,
  showImportButton,
}: HeaderProps) {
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
          <button
            type="button"
            className={`btn btn-sm ${micVerified ? 'btn-verified' : 'btn-secondary'}`}
            onClick={onOpenMicTest}
          >
            {micVerified ? <CheckCircle2 size={15} /> : <Mic size={15} />}
            <span>{micVerified ? 'Microfone OK' : 'Testar Microfone'}</span>
          </button>

          {showImportButton && (
            <button type="button" className="btn btn-ghost btn-sm hide-mobile" onClick={onOpenImport}>
              <Upload size={16} />
              <span>Importar MP3 + LRC</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
