import {
  MelodyNote,
  MusicalMode,
  PitchQuality,
  PitchReading,
  ScoreSnapshot,
  TimelineBucket,
} from '../types/karaoke';
import { centsDiffOctaveInvariant, centsDiffToScale } from '../utils/musicTheory';

/**
 * Fun / Karaoke-friendly pitch tolerances (relaxed for enjoyable social singing):
 * - <= 90 cents (~0.9 semitone): Perfect!
 * - <= 170 cents (~1.7 semitones): Good!
 * - <= 280 cents (~2.8 semitones): Almost!
 */
export const PERFECT_CENTS = 90;
export const GOOD_CENTS = 170;
export const ALMOST_CENTS = 280;

/**
 * Evaluates live vocal pitch frames against transposed song melody notes
 * and computes a fun, generous 0–100 score.
 */
export interface ScoringScaleOptions {
  /** When true (online studio playbacks without exact MIDI transcription), evaluate pitch against the song's musical scale! */
  scaleAware?: boolean;
  baseKeyIndex?: number;
  mode?: MusicalMode;
}

export class KaraokeScoringEngine {
  private notes: MelodyNote[];
  private semitoneShift: number;
  private rampSamples: number;
  private scaleAware: boolean;
  private baseKeyIndex: number;
  private mode: MusicalMode;

  private weightedScoreSum = 0;
  private totalActiveSamples = 0;
  private voicedActiveSamples = 0;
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

  constructor(notes: MelodyNote[], semitoneShift: number, options?: ScoringScaleOptions) {
    this.notes = notes;
    this.semitoneShift = semitoneShift;
    this.scaleAware = Boolean(options?.scaleAware);
    this.baseKeyIndex = options?.baseKeyIndex ?? 0;
    this.mode = options?.mode ?? 'Maior';
    // Progressive score ramp so the 5 The Voice judges (10, 20, 50, 70, 90)
    // turn dramatically as the singer builds their performance through the song!
    const totalVocalSeconds = notes.reduce((acc, n) => acc + n.duration, 0);
    const rampSeconds = Math.max(8, Math.min(totalVocalSeconds * 0.82, 55));
    this.rampSamples = Math.round(rampSeconds * 28);
  }

  reset(): void {
    this.weightedScoreSum = 0;
    this.totalActiveSamples = 0;
    this.voicedActiveSamples = 0;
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
    // Generous 0.10s onset grace margin so natural vocal attack & breathing aren't penalized
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i];
      const onset = Math.min(n.start + 0.1, n.start + n.duration * 0.35);
      if (songTime >= onset && songTime <= n.start + n.duration) {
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

    let targetMidi = activeNote.midi + this.semitoneShift;
    this.activeTargetMidi = targetMidi;
    this.totalActiveSamples += 1;

    let frameWeight = 0;
    let quality: PitchQuality = 'off';
    let centsError: number | null = null;

    if (reading.midi !== null) {
      this.voicedActiveSamples += 1;
      if (this.scaleAware) {
        // Evaluate sung pitch against the song's real musical scale so singing the real melody
        // over a studio playback scores accurately!
        const scaleEval = centsDiffToScale(
          reading.midi,
          this.baseKeyIndex + this.semitoneShift,
          this.mode,
        );
        centsError = scaleEval.cents;
        targetMidi = scaleEval.nearestMidi;
        this.activeTargetMidi = targetMidi;
      } else {
        centsError = centsDiffOctaveInvariant(reading.midi, targetMidi);
      }
      const absCents = Math.abs(centsError);

      if (absCents <= PERFECT_CENTS) {
        quality = 'perfect';
        frameWeight = 1.0;
        this.perfectSamples += 1;
        this.combo += 1;
      } else if (absCents <= GOOD_CENTS) {
        quality = 'good';
        const ratio = (absCents - PERFECT_CENTS) / (GOOD_CENTS - PERFECT_CENTS);
        frameWeight = 1.0 - ratio * 0.16; // 1.0 -> 0.84
        this.goodSamples += 1;
        this.combo += 1;
      } else if (absCents <= ALMOST_CENTS) {
        quality = 'almost';
        const ratio = (absCents - GOOD_CENTS) / (ALMOST_CENTS - GOOD_CENTS);
        frameWeight = 0.80 - ratio * 0.25; // 0.80 -> 0.55
        this.almostSamples += 1;
        this.combo = Math.max(0, Math.floor(this.combo * 0.75));
      } else {
        quality = 'off';
        // Still reward vocal participation so casual singers get fun scores
        frameWeight = 0.28;
        this.offSamples += 1;
        this.combo = 0;
      }
    } else if (reading.volume > 0.08) {
      // Unvoiced consonant/breath while singing: gentle partial credit
      this.voicedActiveSamples += 1;
      quality = 'almost';
      frameWeight = 0.45;
      this.almostSamples += 1;
    } else {
      quality = 'off';
      frameWeight = 0.04;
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

  getSnapshot(isFinal = false): ScoreSnapshot {
    let score = 0;
    if (this.totalActiveSamples > 0 && this.voicedActiveSamples > 0) {
      const denom = isFinal
        ? this.totalActiveSamples
        : Math.max(this.totalActiveSamples, this.rampSamples);
      const linearRatio = Math.max(
        0,
        Math.min(1, this.weightedScoreSum / denom),
      );
      // Friendly karaoke boost curve: builds smoothly during singing so the 5 judges
      // turn progressively at 10, 20, 50, 70, and 90!
      const boosted = Math.pow(linearRatio, 0.72);
      const comboBonus = Math.min(0.06, this.maxCombo * 0.0009);
      score = Math.max(0, Math.min(100, Math.round((boosted + comboBonus) * 100)));
    }

    const timeline: TimelineBucket[] = [...this.bucketSums.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([idx, data]) => ({
        time: idx * this.bucketSizeSec,
        accuracy:
          data.count > 0
            ? Math.min(100, Math.round(Math.pow(data.sum / data.count, 0.75) * 100))
            : 0,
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
  if (score >= 93) {
    return {
      grade: 'S+',
      label: 'Lenda do Karaokê',
      color: '#22d3ee',
      message: 'Incrível! Afinação digna de palco principal e chuva de aplausos.',
    };
  }
  if (score >= 82) {
    return {
      grade: 'S',
      label: 'Estrela do Palco',
      color: '#34d399',
      message: 'Apresentação brilhante! Pode puxar a próxima música da noite.',
    };
  }
  if (score >= 68) {
    return {
      grade: 'A',
      label: 'Mandou Muito Bem',
      color: '#a78bfa',
      message: 'Ótima performance! Energia lá em cima e afinação muito gostosa de ouvir.',
    };
  }
  if (score >= 48) {
    return {
      grade: 'B',
      label: 'Cantou com a Alma',
      color: '#fbbf24',
      message: 'Super divertido! Testar subir ou descer o tom pode deixar sua voz ainda mais solta.',
    };
  }
  if (score >= 22) {
    return {
      grade: 'C',
      label: 'Aquecendo os Motores',
      color: '#fb923c',
      message: 'Coragem nota 100! Ative o Guia Vocal e bora pra revanche.',
    };
  }
  return {
    grade: 'D',
    label: 'Modo Mímico?',
    color: '#f43f5e',
    message: 'Confira no Teste de Microfone se o áudio está captando bem sua voz e tente de novo!',
  };
}
