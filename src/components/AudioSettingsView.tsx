import { useEffect, useState } from 'react';
import {
  Mic,
  CheckCircle2,
  SlidersHorizontal,
  Volume2,
  Music,
  Minus,
  Plus,
  RotateCcw,
  Trophy,
  Upload,
  Timer,
  Headphones,
} from 'lucide-react';
import { PlaybackDefaults } from '../types/karaoke';
import { DEFAULT_PLAYBACK_SETTINGS } from '../utils/storage';
import { formatSemitoneShift, previewKeyTone, unlockAudioContext } from '../utils/musicTheory';
import {
  listAudioInputDevices,
  preApproveMicrophone,
  setKeepWarmMicStream,
} from '../audio/pitchDetector';

interface AudioSettingsViewProps {
  defaults: PlaybackDefaults;
  micVerified: boolean;
  rankingCount: number;
  onUpdateDefaults: (next: PlaybackDefaults) => void;
  onMicApproved: () => void;
  onOpenMicTest: () => void;
  onOpenRanking: () => void;
  onOpenImport: () => void;
}

export function AudioSettingsView({
  defaults,
  micVerified,
  rankingCount,
  onUpdateDefaults,
  onMicApproved,
  onOpenMicTest,
  onOpenRanking,
  onOpenImport,
}: AudioSettingsViewProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [approvingMic, setApprovingMic] = useState(false);
  const [micApproveError, setMicApproveError] = useState<string | null>(null);

  useEffect(() => {
    void listAudioInputDevices().then(setDevices).catch(() => {});
  }, [micVerified]);

  const handleApproveMicDefault = async () => {
    unlockAudioContext();
    setApprovingMic(true);
    setMicApproveError(null);
    try {
      setKeepWarmMicStream(true);
      await preApproveMicrophone(defaults.micDeviceId);
      onUpdateDefaults({
        ...defaults,
        autoApproveMic: true,
        micApproved: true,
      });
      onMicApproved();
      const updated = await listAudioInputDevices();
      setDevices(updated);
    } catch (err) {
      setMicApproveError(
        err instanceof Error
          ? err.message
          : 'Permita o microfone no navegador para ativar a aprovação automática.',
      );
    } finally {
      setApprovingMic(false);
    }
  };

  const handlePreviewDefaultTone = async () => {
    setPreviewing(true);
    try {
      await previewKeyTone(60, 'Maior', defaults.defaultSemitoneShift);
    } finally {
      window.setTimeout(() => setPreviewing(false), 1100);
    }
  };

  return (
    <main className="settings-page">
      <div className="settings-header-card">
        <div className="settings-header-icon">
          <SlidersHorizontal size={22} />
        </div>
        <div>
          <h1>Testes de Áudio & Padrões</h1>
          <p>
            Teste o microfone do celular/PC e defina seus padrões de reprodução para todas as músicas.
          </p>
        </div>
      </div>

      {/* Section 1: Microphone Test & Default Auto-Approval */}
      <section className="settings-card">
        <div className="panel-header">
          <span className="panel-title">
            <Mic size={17} />
            Microfone & Aprovação Padrão
          </span>
          <span className={`settings-status-pill ${micVerified ? 'ok' : 'pending'}`}>
            {micVerified ? (
              <>
                <CheckCircle2 size={13} /> Aprovado (Padrão)
              </>
            ) : (
              'Pendente'
            )}
          </span>
        </div>

        <label className="toggle-row">
          <div>
            <div className="toggle-label">Aprovar microfone automaticamente ao cantar</div>
            <div className="toggle-hint">
              Mantém o microfone autorizado como padrão entre as músicas sem pedir permissão toda hora
            </div>
          </div>
          <input
            type="checkbox"
            checked={defaults.autoApproveMic}
            onChange={(e) => {
              const checked = e.target.checked;
              setKeepWarmMicStream(checked);
              onUpdateDefaults({ ...defaults, autoApproveMic: checked });
            }}
            className="toggle-switch"
          />
        </label>

        <div className="mic-default-actions">
          <button
            type="button"
            className={`btn btn-lg settings-full-btn ${micVerified ? 'btn-verified' : 'btn-primary'}`}
            disabled={approvingMic}
            onClick={() => void handleApproveMicDefault()}
          >
            {micVerified ? <CheckCircle2 size={18} /> : <Mic size={18} />}
            <span>
              {approvingMic
                ? 'Autorizando microfone...'
                : micVerified
                  ? 'Microfone Aprovado como Padrão ✓'
                  : 'Aprovar Microfone como Padrão Agora'}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-secondary settings-full-btn"
            onClick={onOpenMicTest}
          >
            <Mic size={16} />
            <span>Abrir Teste Completo (Onda + Gravar/Ouvir)</span>
          </button>
        </div>

        {micApproveError && <p className="error-text">{micApproveError}</p>}

        {devices.length > 0 && (
          <label className="form-field">
            <span>Microfone padrão selecionado</span>
            <select
              value={defaults.micDeviceId ?? ''}
              onChange={(e) =>
                onUpdateDefaults({
                  ...defaults,
                  micDeviceId: e.target.value || undefined,
                })
              }
            >
              <option value="">Padrão do aparelho (Automático)</option>
              {devices.map((dev, idx) => (
                <option key={dev.deviceId || idx} value={dev.deviceId}>
                  {dev.label || `Microfone ${idx + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {/* Section 2: Default Playback Preferences */}
      <section className="settings-card">
        <div className="panel-header">
          <span className="panel-title">
            <Headphones size={17} />
            Padrões de Reprodução
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => onUpdateDefaults({ ...DEFAULT_PLAYBACK_SETTINGS, micDeviceId: defaults.micDeviceId })}
          >
            <RotateCcw size={13} />
            <span>Restaurar</span>
          </button>
        </div>

        {/* Default Semitone Shift */}
        <div className="settings-subpanel">
          <div className="panel-header">
            <span className="toggle-label">
              <Music size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Tom padrão: <strong>{formatSemitoneShift(defaults.defaultSemitoneShift)}</strong>
            </span>
            <button
              type="button"
              className={`btn btn-xs ${previewing ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => void handlePreviewDefaultTone()}
            >
              <Volume2 size={13} />
              <span>{previewing ? 'Tocando...' : 'Ouvir tom'}</span>
            </button>
          </div>

          <div className="transpose-controls">
            <button
              type="button"
              className="transpose-step-btn"
              disabled={defaults.defaultSemitoneShift <= -6}
              onClick={() =>
                onUpdateDefaults({
                  ...defaults,
                  defaultSemitoneShift: Math.max(-6, defaults.defaultSemitoneShift - 1),
                })
              }
              aria-label="Baixar tom padrão"
            >
              <Minus size={17} />
            </button>
            <div className="transpose-slider-wrap">
              <input
                type="range"
                min={-6}
                max={6}
                step={1}
                value={defaults.defaultSemitoneShift}
                onChange={(e) =>
                  onUpdateDefaults({
                    ...defaults,
                    defaultSemitoneShift: Number(e.target.value),
                  })
                }
                className="range-slider"
              />
              <div className="transpose-ticks">
                <span>-6</span>
                <span>-3</span>
                <span>0</span>
                <span>+3</span>
                <span>+6</span>
              </div>
            </div>
            <button
              type="button"
              className="transpose-step-btn"
              disabled={defaults.defaultSemitoneShift >= 6}
              onClick={() =>
                onUpdateDefaults({
                  ...defaults,
                  defaultSemitoneShift: Math.min(6, defaults.defaultSemitoneShift + 1),
                })
              }
              aria-label="Subir tom padrão"
            >
              <Plus size={17} />
            </button>
          </div>
        </div>

        {/* Default Backing Volume */}
        <div className="volume-row">
          <span>
            Volume padrão do playback ({Math.round(defaults.defaultBackingVolume * 100)}%)
          </span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={defaults.defaultBackingVolume}
            onChange={(e) =>
              onUpdateDefaults({
                ...defaults,
                defaultBackingVolume: Number(e.target.value),
              })
            }
            className="range-slider"
          />
        </div>

        {/* Countdown Preference */}
        <div className="settings-countdown-row">
          <div>
            <div className="toggle-label">
              <Timer size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Contagem regressiva ao iniciar
            </div>
            <div className="toggle-hint">Tempo de preparo antes da música começar</div>
          </div>
          <div className="countdown-pills">
            {([0, 3, 5] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                className={`preset-pill ${defaults.countdownSeconds === sec ? 'active' : ''}`}
                onClick={() => onUpdateDefaults({ ...defaults, countdownSeconds: sec })}
              >
                {sec === 0 ? 'Sem' : `${sec}s`}
              </button>
            ))}
          </div>
        </div>

        {/* Toggles */}
        <label className="toggle-row">
          <div>
            <div className="toggle-label">Guia vocal ligado nas músicas demo</div>
            <div className="toggle-hint">Toca uma melodia suave de referência nas faixas demo</div>
          </div>
          <input
            type="checkbox"
            checked={defaults.defaultVocalGuide}
            onChange={(e) =>
              onUpdateDefaults({ ...defaults, defaultVocalGuide: e.target.checked })
            }
            className="toggle-switch"
          />
        </label>

        <label className="toggle-row">
          <div>
            <div className="toggle-label">Remover voz por padrão em MP3 importados</div>
            <div className="toggle-hint">Ativa o Modo Playback (redução vocal) automaticamente</div>
          </div>
          <input
            type="checkbox"
            checked={defaults.defaultRemoveVocals}
            onChange={(e) =>
              onUpdateDefaults({ ...defaults, defaultRemoveVocals: e.target.checked })
            }
            className="toggle-switch"
          />
        </label>
      </section>

      {/* Section 3: Quick Shortcuts */}
      <section className="settings-shortcuts-grid">
        <button type="button" className="settings-shortcut-card" onClick={onOpenRanking}>
          <Trophy size={20} />
          <div>
            <strong>Ranking dos Cantores</strong>
            <span>{rankingCount > 0 ? `${rankingCount} notas salvas` : 'Ver pódio geral'}</span>
          </div>
        </button>

        <button type="button" className="settings-shortcut-card" onClick={onOpenImport}>
          <Upload size={20} />
          <div>
            <strong>Importar MP3 + LRC</strong>
            <span>Adicionar música do aparelho</span>
          </div>
        </button>
      </section>
    </main>
  );
}
