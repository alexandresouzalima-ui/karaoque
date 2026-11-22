import { PitchReading } from '../types/karaoke';
import { freqToMidi } from '../utils/musicTheory';

const MIN_VOICE_HZ = 75;   // ~D2
const MAX_VOICE_HZ = 1050; // ~C6
const YIN_THRESHOLD = 0.16;
const RMS_NOISE_GATE = 0.015;

export class MicrophonePitchDetector {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private buffer: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  private recentMidis: number[] = [];
  private isRunning = false;

  async start(): Promise<void> {
    if (this.isRunning) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(
        'Seu navegador não suporta captura de microfone (ou exige conexão HTTPS).',
      );
    }

    const constraints: MediaStreamConstraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
      },
      video: false,
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch {
      // Fallback with basic audio constraint for stricter mobile browsers
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;

    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.source.connect(this.analyser);

    this.buffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.recentMidis = [];
    this.isRunning = true;
  }

  stop(): void {
    this.isRunning = false;
    this.recentMidis = [];

    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }

    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.analyser = null;
  }

  get active(): boolean {
    return this.isRunning;
  }

  /**
   * Reads the current microphone frame and estimates pitch using the YIN algorithm
   * with parabolic interpolation and median smoothing.
   */
  sample(): PitchReading {
    const now = performance.now();
    if (!this.isRunning || !this.analyser || !this.audioCtx) {
      return { frequency: null, midi: null, clarity: 0, volume: 0, timestamp: now };
    }

    this.analyser.getFloatTimeDomainData(this.buffer);

    let sumSq = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const v = this.buffer[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.buffer.length);
    const normalizedVolume = Math.min(1, rms * 5.5);

    if (rms < RMS_NOISE_GATE) {
      this.recentMidis = [];
      return {
        frequency: null,
        midi: null,
        clarity: 0,
        volume: normalizedVolume,
        timestamp: now,
      };
    }

    const { frequency, clarity } = detectPitchYin(
      this.buffer,
      this.audioCtx.sampleRate,
    );

    if (frequency === null) {
      return {
        frequency: null,
        midi: null,
        clarity: 0,
        volume: normalizedVolume,
        timestamp: now,
      };
    }

    const rawMidi = freqToMidi(frequency);

    // 3-frame median filter removes sporadic octave glitches while staying responsive (~45ms)
    this.recentMidis.push(rawMidi);
    if (this.recentMidis.length > 3) {
      this.recentMidis.shift();
    }
    const sorted = [...this.recentMidis].sort((a, b) => a - b);
    const smoothedMidi = sorted[Math.floor(sorted.length / 2)];
    const smoothedFreq = 440 * Math.pow(2, (smoothedMidi - 69) / 12);

    return {
      frequency: smoothedFreq,
      midi: smoothedMidi,
      clarity,
      volume: normalizedVolume,
      timestamp: now,
    };
  }
}

/**
 * YIN fundamental frequency estimator (de Cheveigné & Kawahara, 2002).
 */
export function detectPitchYin(
  buf: Float32Array,
  sampleRate: number,
): { frequency: number | null; clarity: number } {
  const halfSize = Math.floor(buf.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / MAX_VOICE_HZ));
  const maxTau = Math.min(halfSize - 1, Math.floor(sampleRate / MIN_VOICE_HZ));

  if (maxTau <= minTau) {
    return { frequency: null, clarity: 0 };
  }

  const yinBuffer = new Float32Array(maxTau + 1);

  // Step 1: Difference function
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfSize; i++) {
      const delta = buf[i] - buf[i + tau];
      sum += delta * delta;
    }
    yinBuffer[tau] = sum;
  }

  // Step 2: Cumulative mean normalized difference function (CMNDF)
  yinBuffer[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += yinBuffer[tau];
    yinBuffer[tau] = runningSum > 0 ? (yinBuffer[tau] * tau) / runningSum : 1;
  }

  // Step 3: Absolute threshold
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (yinBuffer[tau] < YIN_THRESHOLD) {
      while (tau + 1 <= maxTau && yinBuffer[tau + 1] < yinBuffer[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) {
    return { frequency: null, clarity: 0 };
  }

  // Step 4: Parabolic interpolation for sub-sample precision
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxTau) {
    const s0 = yinBuffer[tauEstimate - 1];
    const s1 = yinBuffer[tauEstimate];
    const s2 = yinBuffer[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const frequency = sampleRate / betterTau;
  if (frequency < MIN_VOICE_HZ || frequency > MAX_VOICE_HZ) {
    return { frequency: null, clarity: 0 };
  }

  const clarity = Math.max(0, Math.min(1, 1 - yinBuffer[tauEstimate]));
  return { frequency, clarity };
}
