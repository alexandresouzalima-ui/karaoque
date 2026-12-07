import { LyricLine, MelodyNote, MusicalMode } from '../types/karaoke';
import { freqToMidi, MAJOR_SCALE_INTERVALS, MINOR_SCALE_INTERVALS, normalizePitchClass } from './musicTheory';

export interface LrcQualityReport {
  score: number;
  lineCount: number;
  firstSec: number;
  lastSec: number;
  outOfOrderCount: number;
  duplicateTimestamps: number;
  coverageRatio: number | null;
  isReliable: boolean;
}

const TIME_TAG_GLOBAL_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_WORD_TAG_REGEX = /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/g;
const OFFSET_TAG_REGEX = /^\s*\[offset:\s*([+-]?\d+)\s*\]\s*$/i;
const META_HEADER_REGEX = /^\s*\[(ti|ar|al|au|by|length|re|ve|tool|id|offset):[^\]]*\]\s*$/i;

const NON_SINGABLE_TEXT_REGEX =
  /^(?:[\s♪♫♬♩•·\-_.~*+=|/\\()[\]{}:;,!?]+|(?:compositor(?:es)?|composi[çc][ãa]o|letra(?:\s+e\s+m[úu]sica)?|produ[çc][ãa]o|lyrics?\s*by|music\s*by|synced\s*by|lrc\s*by|editado\s*por|enviado\s*por)\s*:.*|(?:https?:\/\/|www\.).*|(?:\(|\[)?\s*(?:instrumental|intro|introdu[çc][ãa]o|solo|interl[úu]dio|outro|fim|pausa|m[úu]sica)\s*(?:\)|\])?)$/i;

function parseTimeTagMatch(match: RegExpMatchArray): number {
  const minutes = parseInt(match[1], 10);
  const seconds = parseInt(match[2], 10);
  const fracRaw = match[3] ?? '0';
  const frac =
    fracRaw.length === 3
      ? parseInt(fracRaw, 10) / 1000
      : fracRaw.length === 2
        ? parseInt(fracRaw, 10) / 100
        : parseInt(fracRaw, 10) / 10;
  return minutes * 60 + seconds + frac;
}

function cleanLyricLineText(raw: string): string {
  return raw
    .replace(TIME_TAG_GLOBAL_REGEX, ' ')
    .replace(ENHANCED_WORD_TAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isNonSingableLyricText(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  return NON_SINGABLE_TEXT_REGEX.test(clean);
}

/**
 * Extracts [offset:ms] LRC header if present.
 * Standard LRC spec: positive offset shifts lyrics earlier (subtracts from timestamps).
 */
function extractLrcOffsetSec(lines: string[]): number {
  for (const line of lines.slice(0, 12)) {
    const m = line.match(OFFSET_TAG_REGEX);
    if (m) {
      const ms = parseInt(m[1], 10);
      if (Number.isFinite(ms) && Math.abs(ms) <= 30000) {
        return -ms / 1000;
      }
    }
  }
  return 0;
}

/**
 * Analyzes raw LRC text quality BEFORE sorting so we can detect corrupted / out-of-order
 * LRCLIB uploads (the main cause of "letra fora de ordem" and truncated/stacked timestamps).
 */
export function analyzeLrcQuality(
  rawText: string,
  expectedDurationSec?: number,
): LrcQualityReport {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      score: -100,
      lineCount: 0,
      firstSec: 0,
      lastSec: 0,
      outOfOrderCount: 0,
      duplicateTimestamps: 0,
      coverageRatio: null,
      isReliable: false,
    };
  }

  const lines = trimmed.split(/\r?\n/);
  const offsetShift = extractLrcOffsetSec(lines);

  let prevSingleStart: number | null = null;
  let singleTimedCount = 0;
  let outOfOrderCount = 0;
  const parsed: Array<{ start: number; text: string }> = [];

  for (const line of lines) {
    if (META_HEADER_REGEX.test(line)) continue;
    const matches = [...line.matchAll(TIME_TAG_GLOBAL_REGEX)];
    if (matches.length === 0) continue;

    const text = cleanLyricLineText(line);
    if (isNonSingableLyricText(text)) continue;

    if (matches.length === 1) {
      const start = Math.max(0, parseTimeTagMatch(matches[0]) + offsetShift);
      singleTimedCount++;
      if (prevSingleStart !== null && start < prevSingleStart - 0.5) {
        outOfOrderCount++;
      }
      prevSingleStart = start;
      parsed.push({ start, text });
    } else {
      // Multi-timestamp chorus line ([00:35.00][01:50.00]Refrão) is valid standard LRC
      for (const m of matches) {
        const start = Math.max(0, parseTimeTagMatch(m) + offsetShift);
        parsed.push({ start, text });
      }
    }
  }

  if (parsed.length === 0) {
    return {
      score: -100,
      lineCount: 0,
      firstSec: 0,
      lastSec: 0,
      outOfOrderCount: 0,
      duplicateTimestamps: 0,
      coverageRatio: null,
      isReliable: false,
    };
  }

  parsed.sort((a, b) => a.start - b.start);

  // Count stacked/duplicate timestamps (classic corrupted LRC symptom)
  let duplicateTimestamps = 0;
  let maxBurst = 1;
  let curBurst = 1;
  for (let i = 1; i < parsed.length; i++) {
    if (Math.abs(parsed[i].start - parsed[i - 1].start) < 0.08) {
      duplicateTimestamps++;
      curBurst++;
      if (curBurst > maxBurst) maxBurst = curBurst;
    } else {
      curBurst = 1;
    }
  }

  const firstSec = parsed[0].start;
  const lastSec = parsed[parsed.length - 1].start;
  const lineCount = parsed.length;

  let score = 0;

  // 1. Chronological order check (catches scrambled/out-of-order LRCs!)
  const outOfOrderRatio = singleTimedCount > 0 ? outOfOrderCount / singleTimedCount : 0;
  if (outOfOrderCount === 0) {
    score += 18;
  } else if (outOfOrderCount === 1 && singleTimedCount >= 15) {
    score -= 10;
  } else if (outOfOrderCount >= 2 || outOfOrderRatio > 0.08) {
    score -= Math.min(90, 35 + outOfOrderCount * 14);
  }

  // 2. Stacked / identical timestamps check
  const dupRatio = duplicateTimestamps / Math.max(1, lineCount);
  if (maxBurst >= 4 || dupRatio > 0.2) {
    score -= 60;
  } else if (dupRatio > 0.08) {
    score -= 22;
  } else if (duplicateTimestamps === 0) {
    score += 8;
  }

  // 3. Line density & completeness check
  if (lineCount >= 18) score += 12;
  else if (lineCount >= 10) score += 6;
  else if (lineCount < 7) score -= 40;

  const span = Math.max(1, lastSec - firstSec);
  const avgInterval = span / Math.max(1, lineCount - 1);
  if (avgInterval >= 1.2 && avgInterval <= 9.5) {
    score += 10;
  } else if (avgInterval < 0.7 || avgInterval > 14) {
    score -= 24;
  }

  // 4. Coverage against expected song duration (also catches short-version LRC pasted onto extended track!)
  let coverageRatio: number | null = null;
  let coverageOk = true;
  if (expectedDurationSec && expectedDurationSec >= 60) {
    coverageRatio = lastSec / expectedDurationSec;
    const trailingGapSec = expectedDurationSec - lastSec;
    if (lastSec > expectedDurationSec + 16) {
      score -= 48; // LRC extends well past playback (wrong version / live / extended)!
      coverageOk = false;
    } else if (trailingGapSec > 75 && coverageRatio < 0.78) {
      score -= 52; // >75s of music left with zero lyrics (short album LRC pasted onto extended/clip duration!)
      coverageOk = false;
    } else if (coverageRatio < 0.5) {
      score -= 48; // Truncated LRC!
      coverageOk = false;
    } else if (coverageRatio >= 0.72 && coverageRatio <= 1.03 && trailingGapSec <= 65) {
      score += 22;
    } else if (coverageRatio >= 0.55) {
      score += 4;
    }
  }

  const isReliable =
    lineCount >= 8 &&
    outOfOrderCount <= 1 &&
    maxBurst < 4 &&
    dupRatio <= 0.15 &&
    coverageOk;

  return {
    score,
    lineCount,
    firstSec,
    lastSec,
    outOfOrderCount,
    duplicateTimestamps,
    coverageRatio,
    isReliable,
  };
}

/**
 * Parses standard & enhanced LRC format:
 * [mm:ss.xx] Lyric text
 * Supports [offset:ms], multiple timestamps per line, strips <mm:ss.xx> word tags,
 * filters non-singable metadata lines, and guarantees non-overlapping chronological lines.
 */
export function parseLrc(
  rawText: string,
  totalDuration: number,
  options?: { allowPlainFallback?: boolean },
): LyricLine[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const allowPlainFallback = options?.allowPlainFallback ?? true;
  const lines = trimmed.split(/\r?\n/);
  const offsetShift = extractLrcOffsetSec(lines);

  const parsed: Array<{ start: number; text: string; order: number }> = [];
  const seenExact = new Set<string>();
  let orderCounter = 0;

  for (const line of lines) {
    if (META_HEADER_REGEX.test(line)) continue;

    const matches = [...line.matchAll(TIME_TAG_GLOBAL_REGEX)];
    if (matches.length === 0) continue;

    const text = cleanLyricLineText(line);
    if (isNonSingableLyricText(text)) continue;

    for (const m of matches) {
      const start = Math.max(0, Math.round((parseTimeTagMatch(m) + offsetShift) * 100) / 100);
      const exactKey = `${start.toFixed(2)}::${text.toLowerCase()}`;
      if (seenExact.has(exactKey)) continue;
      seenExact.add(exactKey);
      parsed.push({ start, text, order: orderCounter++ });
    }
  }

  // Fallback if user pasted plain lyrics without [mm:ss] timestamps (imported tracks)
  if (parsed.length === 0) {
    if (!allowPlainFallback) return [];
    const plainLines = lines
      .map((l) => l.trim())
      .filter((l) => l && !META_HEADER_REGEX.test(l) && !isNonSingableLyricText(l));
    if (plainLines.length === 0) return [];
    const usableDuration = Math.max(10, totalDuration - 4);
    const step = usableDuration / plainLines.length;
    return plainLines.map((text, idx) => ({
      start: 2 + idx * step,
      end: Math.min(totalDuration, 2 + (idx + 1) * step - 0.15),
      text,
    }));
  }

  // Sort strictly chronologically, preserving file order on exact timestamp ties
  parsed.sort((a, b) => a.start - b.start || a.order - b.order);

  // Merge lines that share virtually the exact same timestamp (< 0.08s apart) so neither gets hidden
  const merged: Array<{ start: number; text: string }> = [];
  for (const item of parsed) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(item.start - prev.start) < 0.08) {
      if (!prev.text.toLowerCase().includes(item.text.toLowerCase())) {
        prev.text = `${prev.text} / ${item.text}`;
      }
    } else {
      merged.push({ start: item.start, text: item.text });
    }
  }

  return merged.map((item, idx) => {
    const nextStart = merged[idx + 1]?.start;
    const end =
      nextStart !== undefined
        ? Math.min(Math.max(item.start + 0.18, nextStart - 0.04), item.start + 9)
        : Math.min(Math.max(totalDuration, item.start + 4), item.start + 6);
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
