import { LyricLine, MelodyNote, MusicalMode } from '../types/karaoke';
import { freqToMidi, MAJOR_SCALE_INTERVALS, MINOR_SCALE_INTERVALS, normalizePitchClass } from './musicTheory';

/**
 * Parses standard LRC format:
 * [mm:ss.xx] Lyric text
 * Supports multiple timestamps per line and plain-text fallback.
 */
export function parseLrc(rawText: string, totalDuration: number): LyricLine[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const parsed: Array<{ start: number; text: string }> = [];

  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    const matches = [...line.matchAll(timeTagRegex)];
    if (matches.length === 0) continue;

    const text = line.replace(timeTagRegex, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const minutes = parseInt(m[1], 10);
      const seconds = parseInt(m[2], 10);
      const fracRaw = m[3] ?? '0';
      const frac =
        fracRaw.length === 3
          ? parseInt(fracRaw, 10) / 1000
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) / 100
            : parseInt(fracRaw, 10) / 10;
      const start = minutes * 60 + seconds + frac;
      parsed.push({ start, text });
    }
  }

  // Fallback if user pasted plain lyrics without [mm:ss] timestamps
  if (parsed.length === 0) {
    const plainLines = lines.map((l) => l.trim()).filter(Boolean);
    if (plainLines.length === 0) return [];
    const usableDuration = Math.max(10, totalDuration - 4);
    const step = usableDuration / plainLines.length;
    return plainLines.map((text, idx) => ({
      start: 2 + idx * step,
      end: Math.min(totalDuration, 2 + (idx + 1) * step - 0.15),
      text,
    }));
  }

  parsed.sort((a, b) => a.start - b.start);

  return parsed.map((item, idx) => {
    const nextStart = parsed[idx + 1]?.start;
    const end =
      nextStart !== undefined
        ? Math.max(item.start + 0.5, Math.min(nextStart - 0.08, item.start + 8))
        : Math.min(totalDuration, item.start + 5);
    return {
      start: item.start,
      end,
      text: item.text,
    };
  });
}

/**
 * Lightweight YIN pitch estimator for offline AudioBuffer analysis
 * to automatically build SingStar target bars for imported MP3/WAV tracks.
 */
function estimateFramePitchHz(frame: Float32Array, sampleRate: number): number | null {
  const n = frame.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.025) return null;

  const minFreq = 85;
  const maxFreq = 750;
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(Math.floor(n / 2), Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau) return null;

  const half = Math.floor(n / 2);
  const diff = new Float32Array(maxTau + 1);
  for (let tau = minTau; tau <= maxTau; tau++) {
    let sum = 0;
    for (let j = 0; j < half; j++) {
      const d = frame[j] - frame[j + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  let runningSum = 0;
  let bestTau = -1;
  let bestVal = 0.28;

  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    if (tau < minTau) continue;
    const cmndf = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
    if (cmndf < bestVal) {
      bestVal = cmndf;
      bestTau = tau;
      if (cmndf < 0.12) break;
    }
  }

  if (bestTau === -1) return null;
  return sampleRate / bestTau;
}

function snapMidiToScale(midi: number, keyIndex: number, mode: MusicalMode): number {
  const intervals = mode === 'Maior' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const rounded = Math.round(midi);
  const pc = normalizePitchClass(rounded);
  let bestMidi = rounded;
  let bestDist = 99;
  for (let offset = -2; offset <= 2; offset++) {
    const cand = rounded + offset;
    const rel = normalizePitchClass(cand - keyIndex);
    if (intervals.includes(rel)) {
      const dist = Math.abs(cand - midi);
      if (dist < bestDist) {
        bestDist = dist;
        bestMidi = cand;
      }
    }
  }
  // Keep within comfortable vocal visual register (C3 = 48 .. C5 = 72)
  while (bestMidi < 48) bestMidi += 12;
  while (bestMidi > 74) bestMidi -= 12;
  return pc >= 0 ? bestMidi : 60;
}

/**
 * Extracts SingStar-style target MelodyNote bars from an imported AudioBuffer
 * aligned with its lyrics (or evenly sliced if no lyrics were given).
 */
export function extractTargetNotesFromAudio(
  audioBuffer: AudioBuffer,
  lyrics: LyricLine[],
  keyIndex: number,
  mode: MusicalMode,
): MelodyNote[] {
  const sampleRate = audioBuffer.sampleRate;
  const ch0 = audioBuffer.getChannelData(0);
  const frameSize = 2048;
  const hopSec = 0.25;
  const notes: MelodyNote[] = [];

  const windows: Array<{ start: number; end: number; text: string }> =
    lyrics.length > 0
      ? lyrics
      : Array.from(
          { length: Math.min(80, Math.max(1, Math.floor((audioBuffer.duration - 2) / 3))) },
          (_, i) => ({
            start: 1 + i * 3,
            end: Math.min(audioBuffer.duration, 1 + (i + 1) * 3 - 0.15),
            text: `Trecho ${i + 1}`,
          }),
        );

  for (const win of windows) {
    const words = win.text.split(/\s+/).filter(Boolean);
    const totalDur = Math.max(0.4, win.end - win.start);
    const sliceCount = Math.min(Math.max(1, words.length), Math.max(1, Math.floor(totalDur / hopSec)));
    const sliceDur = totalDur / sliceCount;

    for (let i = 0; i < sliceCount; i++) {
      const sliceStart = win.start + i * sliceDur;
      const sampleStart = Math.floor(sliceStart * sampleRate);
      if (sampleStart + frameSize >= ch0.length) break;

      const slice = ch0.subarray(sampleStart, sampleStart + frameSize);
      const hz = estimateFramePitchHz(slice, sampleRate);
      const rawMidi = hz ? freqToMidi(hz) : 60 + keyIndex;
      const midi = snapMidiToScale(rawMidi, keyIndex, mode);

      const wordIdx = Math.min(words.length - 1, Math.floor((i / sliceCount) * words.length));
      const label = i === 0 || wordIdx !== Math.floor(((i - 1) / sliceCount) * words.length)
        ? words[wordIdx] ?? ''
        : '';

      // Merge consecutive identical MIDI notes inside the same line if very short
      const prev = notes[notes.length - 1];
      if (
        prev &&
        !label &&
        prev.midi === midi &&
        Math.abs(prev.start + prev.duration - sliceStart) < 0.08 &&
        prev.duration < 1.8
      ) {
        prev.duration += sliceDur * 0.92;
      } else {
        notes.push({
          start: sliceStart,
          duration: Math.max(0.18, sliceDur * 0.9),
          midi,
          lyric: label,
        });
      }
    }
  }

  return notes;
}

export const SAMPLE_LRC_TEMPLATE = `[00:02.00] Primeira frase da sua música
[00:06.50] Segunda frase sincronizada no tempo
[00:11.00] Refrão chegando para testar a afinação
[00:16.00] Cante no tom escolhido e busque a nota 100`;
