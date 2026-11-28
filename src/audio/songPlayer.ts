import { Song } from '../types/karaoke';
import { getSharedAudioContext, midiToFreq } from '../utils/musicTheory';

export interface SongPlayerOptions {
  song: Song;
  semitoneShift: number;
  vocalGuide: boolean;
  backingVolume: number;
  removeVocals?: boolean;
}

/**
 * Triple-mode karaoke audio engine:
 * 1) Demo / Synth-backed songs: lookahead Web Audio polyphonic backing + optional vocal guide
 *    with real-time pitch transposition at exact original BPM.
 * 2) Imported local audio (MP3/WAV): AudioBufferSourceNode with pitch-synced clock.
 * 3) Online catalog audio (Audius full stream / iTunes ad-free stream): fast HTMLAudioElement
 *    streaming with pitch-shifted playbackRate and automatic Web Audio synth fallback on error.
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

  // Demo/synth scheduling state
  private schedulerTimer: number | null = null;
  private nextNoteIdx = 0;
  private nextChordIdx = 0;
  private activeNodes = new Set<AudioScheduledSourceNode>();

  // Imported audio state
  private bufferSource: AudioBufferSourceNode | null = null;
  private playbackRate = 1;

  // Online HTMLAudioElement streaming state
  private audioEl: HTMLAudioElement | null = null;
  private usingStreamAudio = false;
  private isBufferingStream = false;

  constructor(options: SongPlayerOptions) {
    this.options = { ...options };
    const usesSampledAudio =
      (options.song.source === 'imported' && Boolean(options.song.audioBuffer)) ||
      (options.song.source === 'online' && Boolean(options.song.audioUrl));

    this.playbackRate = usesSampledAudio
      ? Math.pow(2, options.semitoneShift / 12)
      : 1;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const shared = getSharedAudioContext();
      if (shared) {
        this.ctx = shared;
      } else {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AudioCtx();
      }
    }

    if (!this.masterGain) {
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

    if (this.options.song.source === 'imported' && this.options.song.audioBuffer) {
      this.usingStreamAudio = false;
      this.isBufferingStream = false;
      this.startCtxTime = ctx.currentTime - this.pausedSongTime / this.playbackRate;
      this.isPlaying = true;
      this.startImportedAudio(ctx, this.pausedSongTime);
    } else if (this.options.song.source === 'online' && this.options.song.audioUrl) {
      // Do NOT advance the lyrics/pitch clock until the audio stream actually starts playing!
      this.isBufferingStream = true;
      this.isPlaying = false;
      const started = await this.startOnlineAudioStream(
        this.options.song.audioUrl,
        this.pausedSongTime,
      );
      this.isBufferingStream = false;
      if (started) {
        this.isPlaying = true;
      } else {
        // Seamless fallback to Web Audio harmonic backing so singing never fails
        this.usingStreamAudio = false;
        this.playbackRate = 1;
        this.startCtxTime = ctx.currentTime - this.pausedSongTime;
        this.isPlaying = true;
        this.startDemoScheduler(this.pausedSongTime);
      }
    } else {
      this.usingStreamAudio = false;
      this.isBufferingStream = false;
      this.startCtxTime = ctx.currentTime - this.pausedSongTime / this.playbackRate;
      this.isPlaying = true;
      this.startDemoScheduler(this.pausedSongTime);
    }
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.pausedSongTime = this.getCurrentTime();
    this.isPlaying = false;
    if (this.audioEl) {
      this.audioEl.pause();
    }
    this.stopSourcesOnly();
  }

  stop(): void {
    this.isPlaying = false;
    this.pausedSongTime = 0;
    this.stopSourcesOnly();
  }

  dispose(): void {
    this.stop();
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
      this.audioEl = null;
    }
    // Keep shared AudioContext open & unlocked for mobile; just disconnect our gain nodes
    try {
      this.vocalGuideGain?.disconnect();
      this.backingGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.masterGain = null;
    this.backingGain = null;
    this.vocalGuideGain = null;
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
    if (this.audioEl) {
      this.audioEl.volume = this.options.backingVolume;
    }
    if (this.backingGain && this.ctx) {
      this.backingGain.gain.setTargetAtTime(
        this.options.backingVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  getCurrentTime(): number {
    if (!this.isPlaying) {
      return this.pausedSongTime;
    }
    if (this.usingStreamAudio && this.audioEl && !Number.isNaN(this.audioEl.currentTime)) {
      return Math.max(0, this.audioEl.currentTime);
    }
    if (!this.ctx) {
      return this.pausedSongTime;
    }
    const elapsedReal = this.ctx.currentTime - this.startCtxTime;
    return Math.max(0, elapsedReal * this.playbackRate);
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  get buffering(): boolean {
    return this.isBufferingStream;
  }

  getActualDuration(): number | null {
    if (
      this.usingStreamAudio &&
      this.audioEl &&
      Number.isFinite(this.audioEl.duration) &&
      this.audioEl.duration > 1
    ) {
      return this.audioEl.duration;
    }
    return null;
  }

  private async startOnlineAudioStream(url: string, offsetSec: number): Promise<boolean> {
    try {
      if (!this.audioEl) {
        const el = new Audio();
        el.preload = 'auto';
        el.src = url;
        this.audioEl = el;
      }

      const el = this.audioEl;
      el.volume = Math.max(0.05, Math.min(1, this.options.backingVolume));

      const pitchEl = el as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      if (this.options.semitoneShift !== 0) {
        pitchEl.preservesPitch = false;
        pitchEl.webkitPreservesPitch = false;
        pitchEl.mozPreservesPitch = false;
        el.playbackRate = this.playbackRate;
      } else {
        pitchEl.preservesPitch = true;
        el.playbackRate = 1;
      }

      // Wait until the stream has buffered enough to play so the clock starts at exact audio onset
      if (el.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          const onCanPlay = () => {
            cleanup();
            resolve();
          };
          const onErr = () => {
            cleanup();
            reject(new Error('Audio load error'));
          };
          const timer = window.setTimeout(() => {
            cleanup();
            reject(new Error('Audio buffer timeout'));
          }, 8000);
          const cleanup = () => {
            window.clearTimeout(timer);
            el.removeEventListener('canplay', onCanPlay);
            el.removeEventListener('error', onErr);
          };
          el.addEventListener('canplay', onCanPlay);
          el.addEventListener('error', onErr);
          el.load();
        });
      }

      if (offsetSec > 0.05) {
        el.currentTime = offsetSec;
      }

      await el.play();
      this.usingStreamAudio = true;
      return true;
    } catch {
      this.usingStreamAudio = false;
      return false;
    }
  }

  private stopSourcesOnly(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    if (this.audioEl) {
      this.audioEl.pause();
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

    // Optional real-time Mid-Side vocal reduction (turns stereo studio MP3 into instrumental playback!)
    if (this.options.removeVocals && buffer.numberOfChannels >= 2) {
      const splitter = ctx.createChannelSplitter(2);
      const invertR = ctx.createGain();
      invertR.gain.value = -1;

      // Side signal (L - R) cancels center-panned lead vocals while keeping stereo instruments!
      const sideMix = ctx.createGain();
      sideMix.gain.value = 0.85;
      const sideHighpass = ctx.createBiquadFilter();
      sideHighpass.type = 'highpass';
      sideHighpass.frequency.value = 180;

      // Preserve warm mono bass (< 180Hz) so kick drum & bassline stay punchy!
      const bassLowpass = ctx.createBiquadFilter();
      bassLowpass.type = 'lowpass';
      bassLowpass.frequency.value = 180;
      const bassGain = ctx.createGain();
      bassGain.gain.value = 0.9;

      src.connect(splitter);
      splitter.connect(sideMix, 0);
      splitter.connect(invertR, 1);
      invertR.connect(sideMix);
      sideMix.connect(sideHighpass);
      sideHighpass.connect(this.backingGain);

      src.connect(bassLowpass);
      bassLowpass.connect(bassGain);
      bassGain.connect(this.backingGain);
    } else {
      src.connect(this.backingGain);
    }

    src.start(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
    this.bufferSource = src;
  }

  private startDemoScheduler(fromTime: number): void {
    const { song } = this.options;

    this.nextNoteIdx = song.notes.findIndex((n) => n.start + n.duration > fromTime);
    if (this.nextNoteIdx === -1) this.nextNoteIdx = song.notes.length;

    this.nextChordIdx = song.chords.findIndex((c) => c.start + c.duration > fromTime);
    if (this.nextChordIdx === -1) this.nextChordIdx = song.chords.length;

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

  private trackNode(node: AudioScheduledSourceNode): void {
    this.activeNodes.add(node);
    node.onended = () => {
      this.activeNodes.delete(node);
    };
  }
}
