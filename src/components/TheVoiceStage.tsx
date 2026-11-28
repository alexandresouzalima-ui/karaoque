import { useEffect, useRef, useState } from 'react';
import { Sparkles, Music } from 'lucide-react';
import { PitchQuality } from '../types/karaoke';

interface TheVoiceStageProps {
  score: number;
  peakScore: number;
  micVolume: number;
  quality: PitchQuality;
  isPlaying: boolean;
  resetKey?: number;
  compact?: boolean;
}

interface JudgeConfig {
  id: number;
  name: string;
  role: string;
  threshold: number;
  accent: string;
  glow: string;
  skin: string;
  hair: string;
  outfit: string;
  accessory: 'headphones' | 'glasses' | 'hat' | 'punk' | 'crown';
  danceClass: string;
}

export const VOICE_JUDGES: JudgeConfig[] = [
  {
    id: 1,
    name: 'DJ Léo',
    role: 'Batida & Ritmo',
    threshold: 10,
    accent: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.55)',
    skin: '#f1c27d',
    hair: '#1e293b',
    outfit: '#0891b2',
    accessory: 'headphones',
    danceClass: 'dance-groove-1',
  },
  {
    id: 2,
    name: 'Bia Pop',
    role: 'Presença de Palco',
    threshold: 20,
    accent: '#ff2e93',
    glow: 'rgba(255, 46, 147, 0.55)',
    skin: '#e0ac69',
    hair: '#4a1d96',
    outfit: '#db2777',
    accessory: 'glasses',
    danceClass: 'dance-groove-2',
  },
  {
    id: 3,
    name: 'Maestro Beto',
    role: 'Harmonia & Tom',
    threshold: 50,
    accent: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.55)',
    skin: '#c68642',
    hair: '#334155',
    outfit: '#b45309',
    accessory: 'hat',
    danceClass: 'dance-groove-3',
  },
  {
    id: 4,
    name: 'Nina Rock',
    role: 'Potência Vocal',
    threshold: 70,
    accent: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.55)',
    skin: '#ffdbac',
    hair: '#be123c',
    outfit: '#6d28d9',
    accessory: 'punk',
    danceClass: 'dance-groove-4',
  },
  {
    id: 5,
    name: 'Diva Sol',
    role: 'Nota Máxima',
    threshold: 90,
    accent: '#34d399',
    glow: 'rgba(52, 211, 153, 0.6)',
    skin: '#8d5524',
    hair: '#0f172a',
    outfit: '#059669',
    accessory: 'crown',
    danceClass: 'dance-groove-5',
  },
];

/**
 * Plays a short, punchy The Voice-style chair-turn chime without interrupting the song.
 */
function playTurnChime(judgeIndex: number): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const baseFreqs = [392, 440, 523.25, 587.33, 659.25];
    const root = baseFreqs[judgeIndex % baseFreqs.length];

    [root, root * 1.25, root * 1.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.055);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.055);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.45);
    });

    window.setTimeout(() => void ctx.close(), 700);
  } catch {
    // ignore audio chime errors
  }
}

function JudgeCharacterSvg({ judge }: { judge: JudgeConfig }) {
  return (
    <svg viewBox="0 0 120 132" className="judge-svg" aria-hidden="true">
      {/* Left dancing arm */}
      <g className="judge-arm-left">
        <path
          d="M34 86 Q16 74 14 52"
          fill="none"
          stroke={judge.outfit}
          strokeWidth="12"
          strokeLinecap="round"
        />
        <circle cx="14" cy="48" r="7" fill={judge.skin} />
      </g>

      {/* Right dancing arm */}
      <g className="judge-arm-right">
        <path
          d="M86 86 Q104 74 106 52"
          fill="none"
          stroke={judge.outfit}
          strokeWidth="12"
          strokeLinecap="round"
        />
        <circle cx="106" cy="48" r="7" fill={judge.skin} />
      </g>

      {/* Torso / stage jacket */}
      <path
        d="M32 126 L36 82 Q60 72 84 82 L88 126 Z"
        fill={judge.outfit}
      />
      <path d="M51 80 L60 100 L69 80 Z" fill="#f8fafc" opacity="0.9" />

      {/* Head group with rhythmic head-bob */}
      <g className="judge-head">
        {/* Hair behind */}
        {judge.accessory === 'glasses' && (
          <ellipse cx="60" cy="46" rx="28" ry="26" fill={judge.hair} />
        )}
        {judge.accessory === 'crown' && (
          <ellipse cx="60" cy="48" rx="30" ry="27" fill={judge.hair} />
        )}

        {/* Face */}
        <circle cx="60" cy="48" r="22" fill={judge.skin} />

        {/* Hair top */}
        {judge.accessory === 'headphones' && (
          <path d="M38 44 Q42 22 60 22 Q78 22 82 44 Q70 34 60 35 Q50 34 38 44 Z" fill={judge.hair} />
        )}
        {judge.accessory === 'punk' && (
          <path
            d="M40 42 L45 18 L54 28 L60 12 L68 28 L76 18 L80 42 Q60 32 40 42 Z"
            fill={judge.hair}
          />
        )}
        {judge.accessory === 'glasses' && (
          <path d="M36 45 Q42 20 60 22 Q78 20 84 45 Q72 34 60 34 Q48 34 36 45 Z" fill={judge.hair} />
        )}
        {judge.accessory === 'crown' && (
          <path d="M36 45 Q44 22 60 24 Q76 22 84 45 Q70 35 60 35 Q50 35 36 45 Z" fill={judge.hair} />
        )}

        {/* Accessories */}
        {judge.accessory === 'headphones' && (
          <>
            <path d="M35 46 A25 25 0 0 1 85 46" fill="none" stroke={judge.accent} strokeWidth="4.5" />
            <rect x="31" y="42" width="8" height="15" rx="4" fill={judge.accent} />
            <rect x="81" y="42" width="8" height="15" rx="4" fill={judge.accent} />
          </>
        )}

        {judge.accessory === 'hat' && (
          <>
            <ellipse cx="60" cy="30" rx="28" ry="6" fill="#1e293b" />
            <path d="M41 30 L45 14 Q60 10 75 14 L79 30 Z" fill="#1e293b" />
            <rect x="43" y="24" width="34" height="4" fill={judge.accent} />
          </>
        )}

        {judge.accessory === 'crown' && (
          <path
            d="M44 26 L48 12 L55 20 L60 8 L65 20 L72 12 L76 26 Z"
            fill="#fbbf24"
            stroke="#fef08a"
            strokeWidth="1.5"
          />
        )}

        {/* Eyes / Sunglasses */}
        {judge.accessory === 'glasses' ? (
          <>
            <rect x="43" y="42" width="14" height="9" rx="4" fill="#0f172a" stroke={judge.accent} strokeWidth="2" />
            <rect x="63" y="42" width="14" height="9" rx="4" fill="#0f172a" stroke={judge.accent} strokeWidth="2" />
            <line x1="57" y1="46" x2="63" y2="46" stroke={judge.accent} strokeWidth="2" />
          </>
        ) : (
          <>
            <circle cx="52" cy="46" r="2.7" fill="#0f172a" />
            <circle cx="68" cy="46" r="2.7" fill="#0f172a" />
            <circle cx="53" cy="45" r="0.9" fill="#fff" />
            <circle cx="69" cy="45" r="0.9" fill="#fff" />
          </>
        )}

        {/* Big excited smile */}
        <path
          d="M50 55 Q60 65 70 55"
          fill="#fff"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export function TheVoiceStage({
  score: _liveScore,
  peakScore,
  micVolume,
  quality,
  isPlaying: _isPlaying,
  resetKey = 0,
  compact = false,
}: TheVoiceStageProps) {
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [recentlyTurnedId, setRecentlyTurnedId] = useState<number | null>(null);
  const prevTurnedCountRef = useRef(0);
  const bannerTimeoutRef = useRef<number | null>(null);

  const turnedCount = VOICE_JUDGES.filter((j) => peakScore >= j.threshold).length;

  // Reset tracker when peakScore resets to 0 or resetKey increments (restart / snap to 1st verse)
  useEffect(() => {
    if (peakScore === 0) {
      prevTurnedCountRef.current = 0;
      setBannerText(null);
      setRecentlyTurnedId(null);
    }
  }, [peakScore, resetKey]);

  // Trigger celebratory chime & toast whenever a new judge turns!
  useEffect(() => {
    if (turnedCount > prevTurnedCountRef.current) {
      const newlyTurned = VOICE_JUDGES[turnedCount - 1];
      prevTurnedCountRef.current = turnedCount;

      if (newlyTurned) {
        playTurnChime(turnedCount - 1);
        setRecentlyTurnedId(newlyTurned.id);
        setBannerText(
          turnedCount === 5
            ? '👑 TODOS OS 5 JURADOS VIRARAM!! SHOW HISTÓRICO!!'
            : `🔴 ${newlyTurned.name} VIROU A CADEIRA! (${turnedCount}/5)`,
        );

        if (bannerTimeoutRef.current !== null) {
          window.clearTimeout(bannerTimeoutRef.current);
        }
        bannerTimeoutRef.current = window.setTimeout(() => {
          setBannerText(null);
          setRecentlyTurnedId(null);
        }, 2800);
      }
    }
  }, [turnedCount]);

  useEffect(() => {
    return () => {
      if (bannerTimeoutRef.current !== null) {
        window.clearTimeout(bannerTimeoutRef.current);
      }
    };
  }, []);

  const nextJudge = VOICE_JUDGES.find((j) => peakScore < j.threshold);
  const energyScale = 1 + Math.min(0.18, micVolume * 0.2);

  return (
    <div
      className={`voice-stage ${compact ? 'voice-stage-compact' : ''} ${
        turnedCount === 5 ? 'voice-stage-all-turned' : ''
      }`}
    >
      {/* Dynamic Concert Spotlights */}
      <div className="voice-spotlights" aria-hidden="true">
        {VOICE_JUDGES.map((judge) => {
          const isTurned = peakScore >= judge.threshold;
          return (
            <div
              key={judge.id}
              className={`voice-beam ${isTurned ? 'beam-lit' : ''}`}
              style={
                isTurned
                  ? {
                      background: `linear-gradient(180deg, ${judge.glow}, transparent 85%)`,
                    }
                  : undefined
              }
            />
          );
        })}
      </div>

      {/* Top Celebration Banner or Next Target Hint */}
      <div className="voice-stage-top">
        {bannerText ? (
          <div className="voice-turn-toast">
            <Sparkles size={16} />
            <span>{bannerText}</span>
          </div>
        ) : (
          <div className="voice-status-pill">
            <Music size={14} />
            <span>
              {turnedCount === 0
                ? 'Cante para virar o 1º jurado aos 10 pontos!'
                : nextJudge
                  ? `${turnedCount}/5 jurados dançando • Próximo vira com ${nextJudge.threshold} pontos!`
                  : '🏆 5/5 jurados virados e dançando ao seu som!'}
            </span>
          </div>
        )}
      </div>

      {/* 5 Spinning & Dancing Judges Row */}
      <div className="voice-judges-row">
        {VOICE_JUDGES.map((judge) => {
          const isTurned = peakScore >= judge.threshold;
          const isFresh = recentlyTurnedId === judge.id;

          return (
            <div
              key={judge.id}
              className={`voice-seat-col ${isTurned ? 'is-turned' : ''} ${isFresh ? 'is-fresh-turn' : ''}`}
            >
              {/* Floating music notes when dancing */}
              {isTurned && (
                <div className="dancing-notes" aria-hidden="true">
                  <span style={{ color: judge.accent }}>♪</span>
                  <span style={{ color: '#fbbf24' }}>♫</span>
                  <span style={{ color: judge.accent }}>★</span>
                </div>
              )}

              {/* 3D Flipping Chair */}
              <div className="chair-scene">
                <div className={`chair-card ${isTurned ? 'chair-turned' : ''}`}>
                  {/* BACK FACE (Before turning — facing away like The Voice) */}
                  <div className="chair-face chair-back">
                    <div className="chair-back-shell">
                      <div className="chair-back-neon" />
                      <div className="chair-back-v">V</div>
                      <div className="chair-threshold-badge">
                        <span>VIRA COM</span>
                        <strong>{judge.threshold}</strong>
                      </div>
                      <div className="chair-back-name">{judge.name}</div>
                    </div>
                    <div className="chair-buzzer-base">
                      <span className="buzzer-btn-off" />
                    </div>
                  </div>

                  {/* FRONT FACE (Turned! Smiling judge dancing!) */}
                  <div
                    className="chair-face chair-front"
                    style={{
                      boxShadow: `0 0 28px ${judge.glow}`,
                      borderColor: judge.accent,
                    }}
                  >
                    <div className="chair-front-cushion">
                      <div
                        className={`judge-dancer-wrap ${isTurned ? judge.danceClass : ''}`}
                        style={{
                          transform: isTurned && quality === 'perfect' ? `scale(${energyScale})` : undefined,
                        }}
                      >
                        <JudgeCharacterSvg judge={judge} />
                      </div>
                    </div>
                    <div className="chair-front-footer">
                      <span className="judge-front-name">{judge.name}</span>
                      <span className="judge-front-role">{judge.role}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Iconic Floor LED Sign ("EU QUERO VOCÊ!") */}
              <div
                className={`voice-floor-sign ${isTurned ? 'lit' : ''}`}
                style={
                  isTurned
                    ? {
                        borderColor: judge.accent,
                        boxShadow: `0 0 18px ${judge.glow}`,
                      }
                    : undefined
                }
              >
                {isTurned ? 'EU QUERO VOCÊ!' : `${judge.threshold} PTS`}
              </div>
            </div>
          );
        })}
      </div>

      {/* Sound-Reactive Stage Floor Visualizer + Milestone Progress Bar */}
      <div className="voice-stage-floor">
        <div className="voice-milestone-track">
          <div
            className="voice-milestone-fill"
            style={{ width: `${Math.min(100, peakScore)}%` }}
          />
          {VOICE_JUDGES.map((judge) => {
            const reached = peakScore >= judge.threshold;
            return (
              <div
                key={judge.id}
                className={`voice-milestone-dot ${reached ? 'reached' : ''}`}
                style={{ left: `${judge.threshold}%` }}
                title={`${judge.name} vira com ${judge.threshold} pontos`}
              >
                <span>{judge.threshold}</span>
              </div>
            );
          })}
        </div>

        {/* Live Voice Pulse Bars */}
        <div className="voice-eq-bars" aria-hidden="true">
          {Array.from({ length: 18 }).map((_, idx) => {
            const wave = Math.sin(idx * 0.7 + micVolume * 12) * 0.5 + 0.5;
            const h = Math.max(14, Math.min(100, Math.round(micVolume * 105 * (0.45 + wave * 0.65))));
            return (
              <span
                key={idx}
                className="voice-eq-bar"
                style={{
                  height: `${h}%`,
                  opacity: micVolume > 0.05 ? 0.9 : 0.25,
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
