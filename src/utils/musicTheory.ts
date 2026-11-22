import { MusicalMode } from '../types/karaoke';

export const NOTE_NAMES_INTL = [
  'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
] as const;

export const NOTE_NAMES_PT = [
  'Dó', 'Dó#', 'Ré', 'Mib', 'Mi', 'Fá', 'Fá#', 'Sol', 'Láb', 'Lá', 'Sib', 'Si',
] as const;

export const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
export const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function normalizePitchClass(index: number): number {
  return ((index % 12) + 12) % 12;
}

export function formatKeyName(keyIndex: number, mode: MusicalMode): string {
  const idx = normalizePitchClass(keyIndex);
  return `${NOTE_NAMES_INTL[idx]} ${mode} (${NOTE_NAMES_PT[idx]})`;
}

export function formatKeyShort(keyIndex: number, mode: MusicalMode): string {
  const idx = normalizePitchClass(keyIndex);
  return `${NOTE_NAMES_INTL[idx]}${mode === 'Menor' ? 'm' : ''}`;
}

export function midiToNoteName(midi: number, includePortuguese = false): string {
  const rounded = Math.round(midi);
  const pc = normalizePitchClass(rounded);
  const octave = Math.floor(rounded / 12) - 1;
  if (includePortuguese) {
    return `${NOTE_NAMES_INTL[pc]}${octave} (${NOTE_NAMES_PT[pc]})`;
  }
  return `${NOTE_NAMES_INTL[pc]}${octave}`;
}

/**
 * Computes signed error in cents between sungMidi and targetMidi,
 * folding octaves so singers with deeper/higher voices (an octave below/above)
 * are evaluated fairly on pitch accuracy.
 */
export function centsDiffOctaveInvariant(sungMidi: number, targetMidi: number): number {
  let diffSemitones = sungMidi - targetMidi;
  while (diffSemitones > 6) diffSemitones -= 12;
  while (diffSemitones < -6) diffSemitones += 12;
  return diffSemitones * 100;
}

/**
 * Projects sungMidi to the closest octave near targetMidi for smooth visual display
 * on the SingStar pitch highway.
 */
export function alignMidiToReference(sungMidi: number, referenceMidi: number): number {
  let aligned = sungMidi;
  while (aligned - referenceMidi > 6) aligned -= 12;
  while (aligned - referenceMidi < -6) aligned += 12;
  return aligned;
}

/**
 * Finds the nearest scale degree in cents if scoring against a musical key
 * without an explicit melody note.
 */
export function centsDiffToScale(
  sungMidi: number,
  keyIndex: number,
  mode: MusicalMode,
): { cents: number; nearestMidi: number } {
  const intervals = mode === 'Maior' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const baseOctave = Math.floor(sungMidi / 12) * 12;
  let bestDiff = Infinity;
  let bestMidi = Math.round(sungMidi);

  for (let octOffset = -12; octOffset <= 12; octOffset += 12) {
    for (const iv of intervals) {
      const candidate = baseOctave + octOffset + normalizePitchClass(keyIndex + iv);
      const diff = (sungMidi - candidate) * 100;
      if (Math.abs(diff) < Math.abs(bestDiff)) {
        bestDiff = diff;
        bestMidi = candidate;
      }
    }
  }
  return { cents: bestDiff, nearestMidi: bestMidi };
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function formatSemitoneShift(shift: number): string {
  if (shift === 0) return 'Original (0)';
  return shift > 0 ? `+${shift} st` : `${shift} st`;
}

/**
 * Plays a short pleasant reference chord/note preview for the selected key
 * so the user can hear the chosen transposition right in the setup modal.
 */
export function previewKeyTone(
  rootMidi: number,
  mode: MusicalMode,
  semitoneShift: number,
): void {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  const now = ctx.currentTime;
  const root = rootMidi + semitoneShift;
  const intervals = mode === 'Maior' ? [0, 4, 7, 12] : [0, 3, 7, 12];

  intervals.forEach((iv, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = idx === 3 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(root + iv), now + idx * 0.08);

    const start = now + idx * 0.08;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.9);
  });

  window.setTimeout(() => {
    void ctx.close();
  }, 1300);
}
