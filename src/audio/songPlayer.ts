import { Song } from '../types/karaoke';
import { midiToFreq } from '../utils/musicTheory';

export interface SongPlayerOptions {
  song: Song;
  semitoneShift: number;
  vocalGuide: boolean;
  backingVolume: number;
}

/**
 * Dual-mode karaoke audio engine:
 * 1) Synthesized polyphonic backing track + optional vocal melody guide for Demo songs
 *    (full real-time transposition without changing tempo).
 * 2) AudioBufferSourceNode playback for Imported MP3/WAV songs with pitch-synced clock.
 */
export class SongPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private vocalGuideGain: GainNode | null = null;
  private backingGain: GainNode | null = null;

  private options: SongPlayerOptions;
  private isPlaying = false;
  private startCtxTime = 0;
  private pausedSongTime = 0;

  // Demo synth scheduling state
  private schedulerTimer: number | null = null;
  private nextNoteIdx = 0;
  private nextChordIdx = 0;
  private nextBeatIdx = 0;
  private activeNodes = new Set<AudioScheduledSourceNode>();

  // Imported audio state
  private bufferSource: AudioBufferSourceNode | null = null;
  private playbackRate = 1;

  constructor(options: SongPlayerOptions) {
    this.options = { ...options };
    this.playbackRate =
      options.song.source === 'imported'
        ? Math.pow(2, options.semitoneShift / 12)
        : 1;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.backingGain = this.ctx.createGain();
      this.backingGain.gain.value = this.options.backingVolume;
      this.backingGain.connect(this.masterGain);

      this.vocalGuideGain = this.ctx.createGain();
      this.vocalGuideGain.gain.value = this.options.vocalGuide ? 0.34 : 0;
      this.vocalGuideGain.connect(this.masterGain);
    }
    return this.ctx;
  }

  async play(fromSongTime = this.pausedSongTime): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    this.stopSourcesOnly();
    this.pausedSongTime = Math.max(0, fromSongTime);
    this.isPlaying = true;
    this.startCtxTime = ctx.currentTime - this.pausedSongTime / this.playbackRate;

    if (this.options.song.source === 'imported' && this.options.song.audioBuffer) {
      this.startImportedAudio(ctx, this.pausedSongTime);
    } else {
      this.startDemoScheduler(this.pausedSongTime);
    }
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.pausedSongTime = this.getCurrentTime();
    this.isPlaying = false;
    this.stopSourcesOnly();
  }

  stop(): void {
    this.isPlaying = false;
    this.pausedSongTime = 0;
    this.stopSourcesOnly();
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.backingGain = null;
      this.vocalGuideGain = null;
    }
  }

  setVocalGuide(enabled: boolean): void {
    this.options.vocalGuide = enabled;
    if (this.vocalGuideGain && this.ctx) {
      this.vocalGuideGain.gain.setTargetAtTime(
        enabled ? 0.34 : 0.0,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setBackingVolume(volume: number): void {
    this.options.backingVolume = Math.max(0, Math.min(1, volume));
    if (this.backingGain && this.ctx) {
      this.backingGain.gain.setTargetAtTime(
        this.options.backingVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.pausedSongTime;
    }
    const elapsedReal = this.ctx.currentTime - this.startCtxTime;
    return Math.max(0, elapsedReal * this.playbackRate);
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  private stopSourcesOnly(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    if (this.bufferSource) {
      try {
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // already stopped
      }
      this.bufferSource = null;
    }

    this.activeNodes.forEach((node) => {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // already stopped
      }
    });
    this.activeNodes.clear();
  }

  private startImportedAudio(ctx: AudioContext, offsetSec: number): void {
    const buffer = this.options.song.audioBuffer;
    if (!buffer || !this.backingGain) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = this.playbackRate;
    src.connect(this.backingGain);
    src.start(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
    this.bufferSource = src;
  }

  private startDemoScheduler(fromTime: number): void {
    const { song } = this.options;
    const beatDur = 60 / song.bpm;

    this.nextNoteIdx = song.notes.findIndex((n) => n.start + n.duration > fromTime);
    if (this.nextNoteIdx === -1) this.nextNoteIdx = song.notes.length;

    this.nextChordIdx = song.chords.findIndex((c) => c.start + c.duration > fromTime);
    if (this.nextChordIdx === -1) this.nextChordIdx = song.chords.length;

    this.nextBeatIdx = Math.ceil(fromTime / beatDur);

    const scheduleAhead = () => {
      if (!this.isPlaying || !this.ctx) return;
      const nowSongTime = this.getCurrentTime();
      const lookaheadEnd = nowSongTime + 0.35;

      // 1. Schedule vocal melody guide notes
      while (
        this.nextNoteIdx < song.notes.length &&
        song.notes[this.nextNoteIdx].start <= lookaheadEnd
      ) {
        const note = song.notes[this.nextNoteIdx];
        this.nextNoteIdx++;
        if (note.start + note.duration <= nowSongTime) continue;

        const playStart = Math.max(note.start, nowSongTime);
        const remaining = note.start + note.duration - playStart;
        const ctxStart = this.startCtxTime + playStart;
        this.triggerLeadNote(
          note.midi + this.options.semitoneShift,
          ctxStart,
          Math.max(0.05, remaining),
        );
      }

      // 2. Schedule accompaniment chords + bass
      while (
        this.nextChordIdx < song.chords.length &&
        song.chords[this.nextChordIdx].start <= lookaheadEnd
      ) {
        const chord = song.chords[this.nextChordIdx];
        this.nextChordIdx++;
        if (chord.start + chord.duration <= nowSongTime) continue;

        const playStart = Math.max(chord.start, nowSongTime);
        const remaining = chord.start + chord.duration - playStart;
        const ctxStart = this.startCtxTime + playStart;
        this.triggerChord(
          chord.notes.map((n) => n + this.options.semitoneShift),
          chord.bass !== undefined ? chord.bass + this.options.semitoneShift : undefined,
          ctxStart,
          Math.max(0.1, remaining),
        );
      }

      // 3. Schedule subtle rhythmic pulse (kick/hat click)
      while (
        this.nextBeatIdx * beatDur <= lookaheadEnd &&
        this.nextBeatIdx * beatDur < song.duration - 0.5
      ) {
        const beatTime = this.nextBeatIdx * beatDur;
        const isDownbeat = this.nextBeatIdx % 4 === 0;
        this.nextBeatIdx++;
        if (beatTime < nowSongTime - 0.02) continue;
        this.triggerPulse(this.startCtxTime + beatTime, isDownbeat);
      }
    };

    scheduleAhead();
    this.schedulerTimer = window.setInterval(scheduleAhead, 80);
  }

  private triggerLeadNote(midi: number, ctxStart: number, duration: number): void {
    if (!this.ctx || !this.vocalGuideGain) return;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    const freq = midiToFreq(midi);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctxStart);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, ctxStart);

    const harmonicGain = this.ctx.createGain();
    harmonicGain.gain.value = 0.14;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, ctxStart);

    const attack = Math.min(0.03, duration * 0.25);
    const release = Math.min(0.08, duration * 0.35);

    env.gain.setValueAtTime(0.0001, ctxStart);
    env.gain.linearRampToValueAtTime(0.55, ctxStart + attack);
    env.gain.setValueAtTime(0.45, Math.max(ctxStart + attack, ctxStart + duration - release));
    env.gain.exponentialRampToValueAtTime(0.0001, ctxStart + duration + 0.03);

    osc.connect(filter);
    osc2.connect(harmonicGain);
    harmonicGain.connect(filter);
    filter.connect(env);
    env.connect(this.vocalGuideGain);

    this.trackNode(osc);
    this.trackNode(osc2);

    osc.start(ctxStart);
    osc2.start(ctxStart);
    osc.stop(ctxStart + duration + 0.05);
    osc2.stop(ctxStart + duration + 0.05);
  }

  private triggerChord(
    midiNotes: number[],
    bassMidi: number | undefined,
    ctxStart: number,
    duration: number,
  ): void {
    if (!this.ctx || !this.backingGain) return;

    // Warm electric-piano style chord voicing
    midiNotes.forEach((midi, idx) => {
      if (!this.ctx || !this.backingGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(midi), ctxStart);
      osc.detune.setValueAtTime((idx - 1) * 4, ctxStart);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, ctxStart);
      filter.frequency.exponentialRampToValueAtTime(650, ctxStart + duration);

      const peak = 0.13 / Math.max(1, Math.sqrt(midiNotes.length));
      env.gain.setValueAtTime(0.0001, ctxStart);
      env.gain.linearRampToValueAtTime(peak, ctxStart + 0.04);
      env.gain.exponentialRampToValueAtTime(peak * 0.45, ctxStart + Math.min(duration, 0.7));
      env.gain.exponentialRampToValueAtTime(0.0001, ctxStart + duration + 0.08);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.backingGain);

      this.trackNode(osc);
      osc.start(ctxStart);
      osc.stop(ctxStart + duration + 0.1);
    });

    // Warm sub/electric bass root
    if (bassMidi !== undefined) {
      const bassOsc = this.ctx.createOscillator();
      const bassEnv = this.ctx.createGain();
      const bassFilter = this.ctx.createBiquadFilter();

      bassOsc.type = 'sine';
      bassOsc.frequency.setValueAtTime(midiToFreq(bassMidi), ctxStart);

      bassFilter.type = 'lowpass';
      bassFilter.frequency.setValueAtTime(320, ctxStart);

      bassEnv.gain.setValueAtTime(0.0001, ctxStart);
      bassEnv.gain.linearRampToValueAtTime(0.22, ctxStart + 0.03);
      bassEnv.gain.exponentialRampToValueAtTime(0.0001, ctxStart + duration + 0.05);

      bassOsc.connect(bassFilter);
      bassFilter.connect(bassEnv);
      bassEnv.connect(this.backingGain);

      this.trackNode(bassOsc);
      bassOsc.start(ctxStart);
      bassOsc.stop(ctxStart + duration + 0.08);
    }
  }

  private triggerPulse(ctxStart: number, isDownbeat: boolean): void {
    if (!this.ctx || !this.backingGain) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDownbeat ? 115 : 820, ctxStart);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 48 : 300, ctxStart + 0.055);

    env.gain.setValueAtTime(0.0001, ctxStart);
    env.gain.linearRampToValueAtTime(isDownbeat ? 0.14 : 0.03, ctxStart + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, ctxStart + 0.07);

    osc.connect(env);
    env.connect(this.backingGain);

    this.trackNode(osc);
    osc.start(ctxStart);
    osc.stop(ctxStart + 0.08);
  }

  private trackNode(node: AudioScheduledSourceNode): void {
    this.activeNodes.add(node);
    node.onended = () => {
      this.activeNodes.delete(node);
    };
  }
}
