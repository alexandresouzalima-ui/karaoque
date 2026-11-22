import { useEffect, useRef } from 'react';
import { MelodyNote, PitchQuality, VoiceTrailPoint } from '../types/karaoke';
import { alignMidiToReference, midiToNoteName } from '../utils/musicTheory';

interface PitchCanvasProps {
  notes: MelodyNote[];
  semitoneShift: number;
  songTimeRef: React.MutableRefObject<number>;
  voiceTrailRef: React.MutableRefObject<VoiceTrailPoint[]>;
  liveVoiceMidiRef: React.MutableRefObject<number | null>;
  liveQualityRef: React.MutableRefObject<PitchQuality>;
  activeTargetMidiRef: React.MutableRefObject<number | null>;
  noteHitProgressRef: React.MutableRefObject<Map<number, number>>;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const QUALITY_COLORS: Record<PitchQuality, string> = {
  perfect: '#22d3ee',
  good: '#34d399',
  almost: '#fbbf24',
  off: '#fb7185',
  silent: '#94a3b8',
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function PitchCanvas({
  notes,
  semitoneShift,
  songTimeRef,
  voiceTrailRef,
  liveVoiceMidiRef,
  liveQualityRef,
  activeTargetMidiRef,
  noteHitProgressRef,
}: PitchCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sparksRef = useRef<Spark[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Compute vertical pitch bounds from transposed notes
    let minMidi = 55;
    let maxMidi = 73;
    if (notes.length > 0) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const n of notes) {
        const m = n.midi + semitoneShift;
        if (m < lo) lo = m;
        if (m > hi) hi = m;
      }
      minMidi = lo - 3;
      maxMidi = hi + 3;
      if (maxMidi - minMidi < 16) {
        const pad = Math.ceil((16 - (maxMidi - minMidi)) / 2);
        minMidi -= pad;
        maxMidi += pad;
      }
    }
    const midRefMidi = (minMidi + maxMidi) / 2;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) observer.observe(canvas.parentElement);

    const windowBefore = 1.8;
    const windowAfter = 5.2;
    const totalWindow = windowBefore + windowAfter;

    let rafId = 0;

    const render = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width <= 0 || height <= 0) {
        rafId = requestAnimationFrame(render);
        return;
      }

      const nowTime = songTimeRef.current;
      const leftGutter = width < 520 ? 38 : 50;
      const trackWidth = width - leftGutter;
      const playheadX = leftGutter + (windowBefore / totalWindow) * trackWidth;

      const padY = 18;
      const usableH = Math.max(40, height - padY * 2);
      const midiRange = Math.max(1, maxMidi - minMidi);
      const midiToY = (m: number) =>
        padY + (1 - (m - minMidi) / midiRange) * usableH;
      const timeToX = (t: number) =>
        playheadX + ((t - nowTime) / totalWindow) * trackWidth;

      // Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#0a0d1c');
      bgGrad.addColorStop(0.5, '#0d1025');
      bgGrad.addColorStop(1, '#090b18');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Horizontal semitone pitch lanes
      const startRow = Math.ceil(minMidi);
      const endRow = Math.floor(maxMidi);
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textBaseline = 'middle';

      for (let m = startRow; m <= endRow; m++) {
        const y = midiToY(m);
        const pc = ((m % 12) + 12) % 12;
        const isC = pc === 0;
        const isNatural = [0, 2, 4, 5, 7, 9, 11].includes(pc);

        ctx.strokeStyle = isC
          ? 'rgba(139, 92, 246, 0.28)'
          : isNatural
            ? 'rgba(148, 163, 184, 0.11)'
            : 'rgba(148, 163, 184, 0.045)';
        ctx.lineWidth = isC ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(leftGutter, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        // Draw note labels every 2 semitones or on C/E/G
        if (isC || pc === 4 || pc === 7) {
          ctx.fillStyle = isC ? 'rgba(167, 139, 250, 0.9)' : 'rgba(148, 163, 184, 0.55)';
          ctx.textAlign = 'right';
          ctx.fillText(midiToNoteName(m), leftGutter - 8, y);
        }
      }

      // Vertical gutter divider
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftGutter, 0);
      ctx.lineTo(leftGutter, height);
      ctx.stroke();

      // Draw Target Melody Note Bars (SingStar / UltraStar style)
      const laneStep = usableH / midiRange;
      const barHeight = Math.max(12, Math.min(24, laneStep * 1.15));

      for (let i = 0; i < notes.length; i++) {
        const note = notes[i];
        const noteEnd = note.start + note.duration;
        if (noteEnd < nowTime - windowBefore - 0.5) continue;
        if (note.start > nowTime + windowAfter + 0.5) break;

        const targetMidi = note.midi + semitoneShift;
        const x1 = timeToX(note.start);
        const x2 = timeToX(noteEnd);
        const barW = Math.max(8, x2 - x1);
        const y = midiToY(targetMidi) - barHeight / 2;

        const isActive = nowTime >= note.start && nowTime <= noteEnd;
        const isPast = nowTime > noteEnd;
        const hitRatio = noteHitProgressRef.current.get(i) ?? 0;

        // Base bar fill
        drawRoundedRect(ctx, x1, y, barW, barHeight, barHeight / 2);
        if (isActive) {
          const activeGrad = ctx.createLinearGradient(x1, y, x1 + barW, y);
          activeGrad.addColorStop(0, 'rgba(139, 92, 246, 0.72)');
          activeGrad.addColorStop(1, 'rgba(236, 72, 153, 0.65)');
          ctx.fillStyle = activeGrad;
        } else if (isPast) {
          ctx.fillStyle = 'rgba(71, 85, 105, 0.35)';
        } else {
          ctx.fillStyle = 'rgba(99, 102, 241, 0.28)';
        }
        ctx.fill();

        // Hit glow overlay inside the note bar
        if (hitRatio > 0.05) {
          const filledW = Math.min(barW, Math.max(barHeight, barW * hitRatio));
          ctx.save();
          drawRoundedRect(ctx, x1, y, filledW, barHeight, barHeight / 2);
          const hitGrad = ctx.createLinearGradient(x1, y, x1 + filledW, y);
          hitGrad.addColorStop(0, 'rgba(34, 211, 238, 0.85)');
          hitGrad.addColorStop(1, 'rgba(52, 211, 153, 0.92)');
          ctx.fillStyle = hitGrad;
          ctx.shadowColor = 'rgba(34, 211, 238, 0.7)';
          ctx.shadowBlur = isActive ? 14 : 6;
          ctx.fill();
          ctx.restore();
        }

        // Crisp border
        drawRoundedRect(ctx, x1, y, barW, barHeight, barHeight / 2);
        ctx.strokeStyle = isActive
          ? 'rgba(255, 255, 255, 0.85)'
          : isPast
            ? 'rgba(148, 163, 184, 0.28)'
            : 'rgba(165, 180, 252, 0.6)';
        ctx.lineWidth = isActive ? 1.8 : 1.1;
        ctx.stroke();

        // Syllable label above or inside bar
        if (note.lyric && barW > 14 && x2 > leftGutter) {
          ctx.font = isActive
            ? '700 12px "Inter", sans-serif'
            : '600 11px "Inter", sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = isActive ? '#ffffff' : 'rgba(226, 232, 240, 0.78)';
          ctx.fillText(note.lyric, Math.max(x1 + 4, leftGutter + 4), y - 3);
        }
      }

      // Playhead vertical laser line
      const playheadGrad = ctx.createLinearGradient(0, 0, 0, height);
      playheadGrad.addColorStop(0, 'rgba(34, 211, 238, 0.05)');
      playheadGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.85)');
      playheadGrad.addColorStop(1, 'rgba(236, 72, 153, 0.15)');
      ctx.strokeStyle = playheadGrad;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(playheadX, 0);
      ctx.lineTo(playheadX, height);
      ctx.stroke();

      // Voice pitch trail ribbon (recent sung notes behind the playhead)
      const trail = voiceTrailRef.current;
      if (trail.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let i = 1; i < trail.length; i++) {
          const prev = trail[i - 1];
          const curr = trail[i];
          if (curr.time - prev.time > 0.18) continue;
          if (curr.time < nowTime - windowBefore - 0.1) continue;

          const xPrev = timeToX(prev.time);
          const xCurr = timeToX(curr.time);
          if (xCurr < leftGutter) continue;

          const yPrev = Math.max(padY, Math.min(height - padY, midiToY(prev.midi)));
          const yCurr = Math.max(padY, Math.min(height - padY, midiToY(curr.midi)));

          const color = QUALITY_COLORS[curr.quality];
          ctx.strokeStyle = color;
          ctx.lineWidth = 5;
          ctx.shadowColor = color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.moveTo(xPrev, yPrev);
          ctx.lineTo(xCurr, yCurr);
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
      }

      // Live voice cursor bead right on the playhead
      const liveMidi = liveVoiceMidiRef.current;
      const liveQuality = liveQualityRef.current;
      if (liveMidi !== null) {
        const ref = activeTargetMidiRef.current ?? midRefMidi;
        const aligned = alignMidiToReference(liveMidi, ref);
        const cy = Math.max(padY, Math.min(height - padY, midiToY(aligned)));
        const cursorColor = QUALITY_COLORS[liveQuality];

        // Spawn celebration sparks on perfect hits
        if (liveQuality === 'perfect' && Math.random() < 0.45) {
          sparksRef.current.push({
            x: playheadX,
            y: cy,
            vx: -1.2 - Math.random() * 2.2,
            vy: (Math.random() - 0.5) * 3.0,
            life: 1.0,
            color: Math.random() > 0.4 ? '#22d3ee' : '#34d399',
          });
        }

        // Outer pulse halo
        ctx.save();
        ctx.beginPath();
        ctx.arc(playheadX, cy, 13, 0, Math.PI * 2);
        ctx.fillStyle = `${cursorColor}33`;
        ctx.fill();

        // Core glowing bead
        ctx.beginPath();
        ctx.arc(playheadX, cy, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = cursorColor;
        ctx.shadowBlur = 16;
        ctx.fill();

        ctx.strokeStyle = cursorColor;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      }

      // Render & update hit sparks
      const sparks = sparksRef.current;
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life -= 0.04;
        if (sp.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = sp.life;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.5 * sp.life + 1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [
    notes,
    semitoneShift,
    songTimeRef,
    voiceTrailRef,
    liveVoiceMidiRef,
    liveQualityRef,
    activeTargetMidiRef,
    noteHitProgressRef,
  ]);

  return (
    <div className="pitch-canvas-shell">
      <canvas ref={canvasRef} className="pitch-canvas" />
    </div>
  );
}
