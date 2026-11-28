import { PitchReading } from '../types/karaoke';
import { freqToMidi, getSharedAudioContext } from '../utils/musicTheory';

const MIN_VOICE_HZ = 75;   // ~D2
const MAX_VOICE_HZ = 1050; // ~C6
const YIN_THRESHOLD = 0.16;
const RMS_NOISE_GATE = 0.015;

// Session-level warm MediaStream cache so mobile/iOS PWA does not re-prompt on every song!
let cachedMicStream: MediaStream | null = null;
let cachedMicDeviceId: string | undefined = undefined;
let keepWarmMicStream = true;

function hasLiveAudioTrack(stream: MediaStream | null): boolean {
  if (!stream) return false;
  return stream.getAudioTracks().some((t) => t.readyState === 'live');
}

export function setKeepWarmMicStream(enabled: boolean): void {
  keepWarmMicStream = enabled;
  if (!enabled && cachedMicStream) {
    cachedMicStream.getTracks().forEach((t) => t.stop());
    cachedMicStream = null;
    cachedMicDeviceId = undefined;
  }
}

export function releaseWarmMicStream(): void {
  if (cachedMicStream) {
    cachedMicStream.getTracks().forEach((t) => t.stop());
    cachedMicStream = null;
    cachedMicDeviceId = undefined;
  }
}

export async function checkMicrophonePermission(): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
  try {
    if (hasLiveAudioTrack(cachedMicStream)) return 'granted';
    if (!navigator.permissions || !navigator.permissions.query) return 'unknown';
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (status.state === 'granted' || status.state === 'prompt' || status.state === 'denied') {
      return status.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function acquireMicStream(deviceId?: string): Promise<MediaStream> {
  if (
    keepWarmMicStream &&
    hasLiveAudioTrack(cachedMicStream) &&
    cachedMicDeviceId === deviceId
  ) {
    cachedMicStream!.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });
    return cachedMicStream!;
  }

  if (cachedMicStream && cachedMicDeviceId !== deviceId) {
    releaseWarmMicStream();
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error(
      'Seu navegador não suporta captura de microfone (ou exige conexão HTTPS).',
    );
  }

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: false,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
      video: false,
    });
  }

  if (keepWarmMicStream) {
    cachedMicStream = stream;
    cachedMicDeviceId = deviceId;
  }
  return stream;
}

/**
 * Authorizes microphone access once (e.g., from Audio Settings) and keeps the
 * session warm (muted while idle) so starting any song never asks again!
 */
export async function preApproveMicrophone(deviceId?: string): Promise<boolean> {
  const stream = await acquireMicStream(deviceId);
  if (keepWarmMicStream) {
    stream.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
  } else {
    stream.getTracks().forEach((t) => t.stop());
  }
  return true;
}

export async function listAudioInputDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'audioinput');
}

export class MicrophonePitchDetector {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private buffer: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(2048 * 4));
  private recentMidis: number[] = [];
  private isRunning = false;
  private monitorEnabled = false;

  async start(deviceId?: string): Promise<void> {
    if (this.isRunning) {
      this.stop();
    }

    this.stream = await acquireMicStream(deviceId);
    this.stream.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });

    const shared = getSharedAudioContext();
    if (shared) {
      this.audioCtx = shared;
    } else {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0;

    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.source.connect(this.analyser);

    this.monitorGain = this.audioCtx.createGain();
    this.monitorGain.gain.value = 0;
    this.source.connect(this.monitorGain);
    this.monitorGain.connect(this.audioCtx.destination);
    this.monitorEnabled = false;

    this.buffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.recentMidis = [];
    this.isRunning = true;
  }

  stop(): void {
    this.isRunning = false;
    this.monitorEnabled = false;
    this.recentMidis = [];

    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore
      }
      this.source = null;
    }

    if (this.monitorGain) {
      try {
        this.monitorGain.disconnect();
      } catch {
        // ignore
      }
      this.monitorGain = null;
    }

    if (this.stream) {
      if (keepWarmMicStream && this.stream === cachedMicStream) {
        // Pause track instead of killing the permission session on mobile/PWA!
        this.stream.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      } else {
        this.stream.getTracks().forEach((track) => track.stop());
      }
      this.stream = null;
    }

    // Do NOT close the shared unlocked AudioContext
    this.audioCtx = null;
    this.analyser = null;
  }

  get active(): boolean {
    return this.isRunning;
  }

  getMediaStream(): MediaStream | null {
    return this.stream;
  }

  getActiveTrackLabel(): string {
    const track = this.stream?.getAudioTracks()[0];
    return track?.label || 'Microfone padrão do sistema';
  }

  setMonitorEnabled(enabled: boolean): void {
    this.monitorEnabled = enabled;
    if (this.monitorGain && this.audioCtx) {
      this.monitorGain.gain.setTargetAtTime(
        enabled ? 0.65 : 0,
        this.audioCtx.currentTime,
        0.03,
      );
    }
  }

  isMonitorEnabled(): boolean {
    return this.monitorEnabled;
  }

  getWaveformSnapshot(): Float32Array {
    if (!this.isRunning || !this.analyser) {
      return this.buffer;
    }
    this.analyser.getFloatTimeDomainData(this.buffer);
    return this.buffer;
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
