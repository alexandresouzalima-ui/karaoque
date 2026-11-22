import { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Mic,
  MicOff,
  CheckCircle2,
  Circle,
  Volume2,
  VolumeX,
  RefreshCw,
  Disc,
  Square,
  Play,
  AlertTriangle,
} from 'lucide-react';
import {
  listAudioInputDevices,
  MicrophonePitchDetector,
} from '../audio/pitchDetector';
import { midiToNoteName } from '../utils/musicTheory';

interface MicTestModalProps {
  selectedDeviceId?: string;
  onSelectDevice: (deviceId: string | undefined) => void;
  onVerified: () => void;
  onClose: () => void;
}

export function MicTestModal({
  selectedDeviceId,
  onSelectDevice,
  onVerified,
  onClose,
}: MicTestModalProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string>(selectedDeviceId ?? '');
  const [activeLabel, setActiveLabel] = useState<string>('');
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live audio telemetry
  const [volume, setVolume] = useState(0);
  const [peakVolume, setPeakVolume] = useState(0);
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  const [detectedHz, setDetectedHz] = useState<number | null>(null);
  const [clarity, setClarity] = useState(0);
  const [monitorOn, setMonitorOn] = useState(false);

  // Verification checklist milestones
  const [voiceHeard, setVoiceHeard] = useState(false);
  const [pitchHeard, setPitchHeard] = useState(false);

  // 4-second voice recording & playback test
  const [isRecording, setIsRecording] = useState(false);
  const [recordSecondsLeft, setRecordSecondsLeft] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  const detectorRef = useRef<MicrophonePitchDetector | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const stopRecordingIfNeeded = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    setIsRecording(false);
    setRecordSecondsLeft(0);
  }, []);

  const stopMic = useCallback(() => {
    stopRecordingIfNeeded();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (detectorRef.current) {
      detectorRef.current.stop();
      detectorRef.current = null;
    }
    setIsListening(false);
    setMonitorOn(false);
    setVolume(0);
    setDetectedNote(null);
    setDetectedHz(null);
    setClarity(0);
  }, [stopRecordingIfNeeded]);

  const startMic = useCallback(
    async (deviceIdToUse?: string) => {
      stopMic();
      setError(null);
      setRecordError(null);

      const detector = new MicrophonePitchDetector();
      try {
        await detector.start(deviceIdToUse || undefined);
        detectorRef.current = detector;
        setIsListening(true);
        setActiveLabel(detector.getActiveTrackLabel());

        // Populate device list once permission is granted (labels become visible!)
        const inputDevices = await listAudioInputDevices();
        setDevices(inputDevices);

        let lastUiTs = 0;

        const drawLoop = (ts: number) => {
          if (!detectorRef.current || !detectorRef.current.active) return;

          const reading = detectorRef.current.sample();
          const waveform = detectorRef.current.getWaveformSnapshot();

          // Draw real-time oscilloscope on canvas
          const canvas = canvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const dpr = Math.min(window.devicePixelRatio || 1, 2);
              const w = canvas.clientWidth;
              const h = canvas.clientHeight;
              if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
                canvas.width = Math.max(1, Math.floor(w * dpr));
                canvas.height = Math.max(1, Math.floor(h * dpr));
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              }

              ctx.fillStyle = '#070914';
              ctx.fillRect(0, 0, w, h);

              // Center reference line
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(0, h / 2);
              ctx.lineTo(w, h / 2);
              ctx.stroke();

              // Waveform stroke
              const grad = ctx.createLinearGradient(0, 0, w, 0);
              grad.addColorStop(0, '#ff2e93');
              grad.addColorStop(0.5, '#8b5cf6');
              grad.addColorStop(1, '#22d3ee');

              ctx.strokeStyle = reading.volume > 0.08 ? grad : 'rgba(148, 163, 184, 0.45)';
              ctx.lineWidth = 2.4;
              ctx.beginPath();

              const step = Math.max(1, Math.floor(waveform.length / w));
              for (let x = 0; x < w; x++) {
                const idx = Math.min(waveform.length - 1, x * step);
                const sample = waveform[idx];
                const y = h / 2 - sample * (h * 0.44);
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
          }

          // Update React HUD ~15Hz
          if (ts - lastUiTs >= 65) {
            lastUiTs = ts;
            setVolume(reading.volume);
            if (reading.volume > 0.1) {
              setVoiceHeard(true);
            }
            setPeakVolume((prev) => Math.max(prev * 0.96, reading.volume));

            if (reading.midi !== null && reading.frequency !== null) {
              setDetectedNote(midiToNoteName(reading.midi, true));
              setDetectedHz(Math.round(reading.frequency));
              setClarity(Math.round(reading.clarity * 100));
              setPitchHeard(true);
            } else {
              setDetectedNote(null);
              setDetectedHz(null);
              setClarity(0);
            }
          }

          rafRef.current = requestAnimationFrame(drawLoop);
        };

        rafRef.current = requestAnimationFrame(drawLoop);
      } catch (err) {
        detector.stop();
        setIsListening(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Permissão de microfone negada ou dispositivo indisponível.',
        );
      }
    },
    [stopMic],
  );

  // Auto-start when modal opens
  useEffect(() => {
    void startMic(selectedDeviceId);
    return () => {
      stopMic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup recorded audio blob URL
  useEffect(() => {
    return () => {
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    };
  }, [recordedAudioUrl]);

  // Notify parent when both voice and pitch are confirmed
  useEffect(() => {
    if (isListening && voiceHeard && pitchHeard) {
      onVerified();
    }
  }, [isListening, voiceHeard, pitchHeard, onVerified]);

  const handleDeviceChange = (newId: string) => {
    setActiveDeviceId(newId);
    onSelectDevice(newId || undefined);
    setVoiceHeard(false);
    setPitchHeard(false);
    void startMic(newId || undefined);
  };

  const handleToggleMonitor = () => {
    if (!detectorRef.current) return;
    const next = !monitorOn;
    detectorRef.current.setMonitorEnabled(next);
    setMonitorOn(next);
  };

  const handleRecordSample = () => {
    setRecordError(null);
    if (isRecording) {
      stopRecordingIfNeeded();
      return;
    }

    const stream = detectorRef.current?.getMediaStream();
    if (!stream) {
      setRecordError('Ative o microfone primeiro para gravar um trecho de teste.');
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      setRecordError('Seu navegador não suporta gravação rápida de áudio.');
      return;
    }

    try {
      // Turn off live monitor during recording to avoid feedback
      if (monitorOn && detectorRef.current) {
        detectorRef.current.setMonitorEnabled(false);
        setMonitorOn(false);
      }

      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const nextUrl = URL.createObjectURL(blob);
          setRecordedAudioUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          // Auto-play the recorded snippet so the user hears their voice immediately
          window.setTimeout(() => {
            void audioPlayerRef.current?.play().catch(() => {
              // Autoplay might be blocked on some mobile browsers; user can press Play
            });
          }, 100);
        }
        setIsRecording(false);
        setRecordSecondsLeft(0);
      };

      recorder.start();
      setIsRecording(true);
      setRecordSecondsLeft(4);

      let remaining = 4;
      recordTimerRef.current = window.setInterval(() => {
        remaining -= 1;
        setRecordSecondsLeft(remaining);
        if (remaining <= 0) {
          stopRecordingIfNeeded();
        }
      }, 1000);
    } catch {
      setRecordError('Não foi possível iniciar a gravação neste navegador.');
      setIsRecording(false);
    }
  };

  const volumePct = Math.min(100, Math.round(volume * 100));
  const peakPct = Math.min(100, Math.round(peakVolume * 100));
  const levelStatus =
    volumePct >= 88
      ? { label: 'Muito alto (afaste um pouco)', cls: 'warn' }
      : volumePct >= 14
        ? { label: 'Captando perfeitamente ✓', cls: 'good' }
        : { label: 'Fale ou cante "Aaaah..."', cls: 'idle' };

  const allChecksPassed = isListening && voiceHeard && pitchHeard;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="mic-test-title">
      <div className="modal-card modal-mictest">
        <div
          className="modal-banner"
          style={{
            background: 'linear-gradient(135deg, #0ea5e9, #8b5cf6)',
          }}
        >
          <div>
            <span className="badge-glass">Diagnóstico de Áudio • PC e Celular</span>
            <h2 id="mic-test-title" className="modal-title">
              Teste de Microfone
            </h2>
            <p className="modal-subtitle">
              Fale, cante uma nota ou grave 4 segundos para ouvir exatamente como sua voz está sendo captada.
            </p>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body mictest-body">
          {/* Device selector row */}
          <div className="mictest-device-row">
            <label className="form-field mictest-select-field">
              <span>Dispositivo de entrada (Microfone)</span>
              <select
                value={activeDeviceId}
                onChange={(e) => handleDeviceChange(e.target.value)}
                disabled={!isListening && devices.length === 0}
              >
                <option value="">Padrão do sistema ({activeLabel || 'Automático'})</option>
                {devices.map((dev, idx) => (
                  <option key={dev.deviceId || idx} value={dev.deviceId}>
                    {dev.label || `Microfone ${idx + 1}`}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className={`btn btn-sm ${isListening ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => (isListening ? stopMic() : void startMic(activeDeviceId || undefined))}
            >
              {isListening ? <MicOff size={15} /> : <Mic size={15} />}
              <span>{isListening ? 'Pausar mic' : 'Ativar mic'}</span>
            </button>
          </div>

          {error && (
            <div className="mictest-error-box">
              <AlertTriangle size={18} />
              <div>
                <strong>Não foi possível acessar o microfone</strong>
                <p>{error}</p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => void startMic(activeDeviceId || undefined)}
              >
                <RefreshCw size={13} />
                <span>Tentar</span>
              </button>
            </div>
          )}

          {/* Live waveform oscilloscope */}
          <div className="oscilloscope-card">
            <div className="oscilloscope-header">
              <span className="oscilloscope-title">Onda de Áudio ao Vivo</span>
              <span className={`level-badge level-${levelStatus.cls}`}>{levelStatus.label}</span>
            </div>
            <div className="oscilloscope-wrap">
              <canvas ref={canvasRef} className="oscilloscope-canvas" />
            </div>

            {/* VU meter bar with peak marker */}
            <div className="vu-meter-row">
              <span className="vu-label">Nível</span>
              <div className="vu-track">
                <div className="vu-fill" style={{ width: `${volumePct}%` }} />
                <div className="vu-peak" style={{ left: `${peakPct}%` }} />
              </div>
              <span className="vu-pct">{volumePct}%</span>
            </div>
          </div>

          {/* Live pitch + recording + checklist grid */}
          <div className="mictest-grid">
            <div className="setup-panel">
              <div className="panel-header">
                <span className="panel-title">Detecção de Afinação (YIN)</span>
                {clarity > 0 && <span className="mono-chip">Clareza {clarity}%</span>}
              </div>

              <div className="tuner-readout-box">
                <div className="tuner-note">{detectedNote ?? '—'}</div>
                <div className="tuner-hz">
                  {detectedHz ? `${detectedHz} Hz` : 'Cante uma vogal longa ("Aaaah")'}
                </div>
              </div>

              {/* Record & Playback test */}
              <div className="record-test-section">
                <div className="record-test-controls">
                  <button
                    type="button"
                    className={`btn btn-sm ${isRecording ? 'btn-danger' : 'btn-primary'}`}
                    onClick={handleRecordSample}
                    disabled={!isListening}
                  >
                    {isRecording ? <Square size={14} /> : <Disc size={15} />}
                    <span>
                      {isRecording
                        ? `Gravando (${recordSecondsLeft}s)... Parar`
                        : 'Gravar 4s e Ouvir minha voz'}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${monitorOn ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={handleToggleMonitor}
                    disabled={!isListening}
                    title="Ative apenas se estiver usando fones de ouvido para evitar eco"
                  >
                    {monitorOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    <span>{monitorOn ? 'Retorno: Ligado' : 'Retorno (fones)'}</span>
                  </button>
                </div>

                {recordError && <p className="error-text">{recordError}</p>}

                {recordedAudioUrl && (
                  <div className="recorded-playback-box">
                    <div className="recorded-playback-header">
                      <Play size={13} />
                      <span>Gravação de teste pronta — ouça abaixo:</span>
                    </div>
                    <audio
                      ref={audioPlayerRef}
                      src={recordedAudioUrl}
                      controls
                      className="recorded-audio-el"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Diagnostic checklist */}
            <div className="setup-panel">
              <div className="panel-header">
                <span className="panel-title">Checklist de Captação</span>
              </div>

              <ul className="mic-checklist">
                <li className={isListening ? 'done' : ''}>
                  {isListening ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  <div>
                    <strong>Permissão do microfone</strong>
                    <span>{isListening ? 'Liberada pelo navegador' : 'Aguardando permissão'}</span>
                  </div>
                </li>
                <li className={isListening && activeLabel ? 'done' : ''}>
                  {isListening && activeLabel ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  <div>
                    <strong>Dispositivo ativo</strong>
                    <span>{activeLabel || 'Nenhum microfone ativo'}</span>
                  </div>
                </li>
                <li className={voiceHeard ? 'done' : ''}>
                  {voiceHeard ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  <div>
                    <strong>Captação de voz</strong>
                    <span>
                      {voiceHeard
                        ? 'Áudio da voz recebido com clareza!'
                        : 'Fale algo no microfone para testar'}
                    </span>
                  </div>
                </li>
                <li className={pitchHeard ? 'done' : ''}>
                  {pitchHeard ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  <div>
                    <strong>Reconhecimento de nota (Afinação)</strong>
                    <span>
                      {pitchHeard
                        ? 'Nota musical detectada! Pronto para nota 0–100.'
                        : 'Cante ou segure um som ("Aaaah")'}
                    </span>
                  </div>
                </li>
              </ul>

              {allChecksPassed && (
                <div className="mic-ready-banner">
                  <CheckCircle2 size={18} />
                  <span>Microfone verificado e pronto para o palco!</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {allChecksPassed ? 'Perfeito, usar este microfone' : 'Concluir teste'}
          </button>
        </div>
      </div>
    </div>
  );
}
