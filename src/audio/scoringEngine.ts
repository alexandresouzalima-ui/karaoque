import {
  MelodyNote,
  PitchQuality,
  PitchReading,
  ScoreSnapshot,
  TimelineBucket,
} from '../types/karaoke';
import { centsDiffOctaveInvariant } from '../utils/musicTheory';

const PERFECT_CENTS = 48;
const GOOD_CENTS = 92;
const ALMOST_CENTS = 155;

/**
 * Evaluates live vocal pitch frames against transposed song melody notes
 * and computes a smooth, fair 0–100 score.
 */
export class KaraokeScoringEngine {
  private notes: MelodyNote[];
  private semitoneShift: number;

  private weightedScoreSum = 0;
  private totalActiveSamples = 0;
  private perfectSamples = 0;
  private goodSamples = 0;
  private almostSamples = 0;
  private offSamples = 0;

  private combo = 0;
  private maxCombo = 0;
  private lastQuality: PitchQuality = 'silent';
  private lastCentsError: number | null = null;
  private activeTargetMidi: number | null = null;

  // Timeline buckets (every 2 seconds)
  private bucketSizeSec = 2;
  private bucketSums = new Map<number, { sum: number; count: number }>();

  constructor(notes: MelodyNote[], semitoneShift: number) {
    this.notes = notes;
    this.semitoneShift = semitoneShift;
  }

  reset(): void {
    this.weightedScoreSum = 0;
    this.totalActiveSamples = 0;
    this.perfectSamples = 0;
    this.goodSamples = 0;
    this.almostSamples = 0;
    this.offSamples = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lastQuality = 'silent';
    this.lastCentsError = null;
    this.activeTargetMidi = null;
    this.bucketSums.clear();
  }

  findActiveNote(songTime: number): MelodyNote | null {
    // Grace margin of 0.06s on note onset so singer isn't punished for human reaction time
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (songTime >= n.start + 0.06 && songTime <= n.start + n.duration) {
        return n;
      }
    }
    return null;
  }

  evaluate(songTime: number, reading: PitchReading): {
    quality: PitchQuality;
    centsError: number | null;
    targetMidi: number | null;
  } {
    const activeNote = this.findActiveNote(songTime);
    if (!activeNote) {
      this.activeTargetMidi = null;
      this.lastCentsError = null;
      this.lastQuality = reading.midi !== null ? 'good' : 'silent';
      return { quality: 'silent', centsError: null, targetMidi: null };
    }

    const targetMidi = activeNote.midi + this.semitoneShift;
    this.activeTargetMidi = targetMidi;
    this.totalActiveSamples += 1;

    let frameWeight = 0;
    let quality: PitchQuality = 'off';
    let centsError: number | null = null;

    if (reading.midi !== null) {
      centsError = centsDiffOctaveInvariant(reading.midi, targetMidi);
      const absCents = Math.abs(centsError);

      if (absCents <= PERFECT_CENTS) {
        quality = 'perfect';
        frameWeight = 1.0;
        this.perfectSamples += 1;
        this.combo += 1;
      } else if (absCents <= GOOD_CENTS) {
        quality = 'good';
        const ratio = (absCents - PERFECT_CENTS) / (GOOD_CENTS - PERFECT_CENTS);
        frameWeight = 1.0 - ratio * 0.28; // 1.0 -> 0.72
        this.goodSamples += 1;
        this.combo += 1;
      } else if (absCents <= ALMOST_CENTS) {
        quality = 'almost';
        const ratio = (absCents - GOOD_CENTS) / (ALMOST_CENTS - GOOD_CENTS);
        frameWeight = 0.65 - ratio * 0.35; // 0.65 -> 0.30
        this.almostSamples += 1;
        this.combo = Math.max(0, Math.floor(this.combo * 0.5));
      } else {
        quality = 'off';
        frameWeight = 0.05;
        this.offSamples += 1;
        this.combo = 0;
      }
    } else {
      quality = 'off';
      frameWeight = 0;
      this.offSamples += 1;
      this.combo = 0;
    }

    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }

    this.weightedScoreSum += frameWeight;
    this.lastQuality = quality;
    this.lastCentsError = centsError;

    const bucketIndex = Math.floor(songTime / this.bucketSizeSec);
    const existing = this.bucketSums.get(bucketIndex) ?? { sum: 0, count: 0 };
    existing.sum += frameWeight;
    existing.count += 1;
    this.bucketSums.set(bucketIndex, existing);

    return { quality, centsError, targetMidi };
  }

  getSnapshot(): ScoreSnapshot {
    const rawScore =
      this.totalActiveSamples > 0
        ? (this.weightedScoreSum / this.totalActiveSamples) * 100
        : 0;

    const score = Math.max(0, Math.min(100, Math.round(rawScore)));

    const timeline: TimelineBucket[] = [...this.bucketSums.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([idx, data]) => ({
        time: idx * this.bucketSizeSec,
        accuracy: data.count > 0 ? Math.round((data.sum / data.count) * 100) : 0,
      }));

    return {
      score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      perfectSamples: this.perfectSamples,
      goodSamples: this.goodSamples,
      almostSamples: this.almostSamples,
      offSamples: this.offSamples,
      totalActiveSamples: this.totalActiveSamples,
      lastQuality: this.lastQuality,
      lastCentsError: this.lastCentsError,
      activeTargetMidi: this.activeTargetMidi,
      timeline,
    };
  }
}

export function getScoreRank(score: number): {
  grade: string;
  label: string;
  color: string;
  message: string;
} {
  if (score >= 92) {
    return {
      grade: 'S+',
      label: 'Afinação de Estúdio',
      color: '#22d3ee',
      message: 'Incrível! Você cravou praticamente todas as notas no tom exato.',
    };
  }
  if (score >= 82) {
    return {
      grade: 'S',
      label: 'Estrela do Palco',
      color: '#34d399',
      message: 'Apresentação brilhante! Afinação super firme e consistente.',
    };
  }
  if (score >= 70) {
    return {
      grade: 'A',
      label: 'Mandou Muito Bem',
      color: '#a78bfa',
      message: 'Ótima performance! Pequenos ajustes e você chega na nota máxima.',
    };
  }
  if (score >= 55) {
    return {
      grade: 'B',
      label: 'No Caminho Certo',
      color: '#fbbf24',
      message: 'Bom trabalho! Experimente ajustar o tom (+/- semitons) para ficar ainda mais confortável.',
    };
  }
  if (score >= 35) {
    return {
      grade: 'C',
      label: 'Aquecendo a Voz',
      color: '#fb923c',
      message: 'Dica: ative o Guia Vocal e teste mudar o tom antes de começar.',
    };
  }
  return {
    grade: 'D',
    label: 'Valeu a Coragem!',
    color: '#f43f5e',
    message: 'Confira se o microfone está captando bem sua voz e tente de novo!',
  };
}
