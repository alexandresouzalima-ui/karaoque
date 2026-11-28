interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
  getIframe?: () => HTMLIFrameElement;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiLoadPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );

    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API indisponível.'));
      }
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        apiLoadPromise = null;
        reject(new Error('Falha ao carregar YouTube IFrame API.'));
      };
      document.head.appendChild(script);
    }

    let elapsed = 0;
    const poll = window.setInterval(() => {
      elapsed += 200;
      if (window.YT && window.YT.Player) {
        window.clearInterval(poll);
        resolve(window.YT);
      } else if (elapsed >= 10000) {
        window.clearInterval(poll);
        apiLoadPromise = null;
        reject(new Error('Tempo esgotado ao carregar player do YouTube.'));
      }
    }, 200);
  });

  return apiLoadPromise;
}

export function preloadYouTubeIframeApi(): void {
  void loadYouTubeIframeApi().catch(() => {
    // ignore preload errors; will retry on mount
  });
}

export interface StudioYouTubeCallbacks {
  onStateChange?: (state: 'playing' | 'paused' | 'buffering' | 'ended') => void;
  onError?: (code: number) => void;
}

export interface MountYouTubeOptions {
  autoplay?: boolean;
  startMuted?: boolean;
}

export class StudioYouTubePlayer {
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private isPlayingState = false;
  private isBufferingState = false;
  private callbacks: StudioYouTubeCallbacks;

  constructor(callbacks: StudioYouTubeCallbacks = {}) {
    this.callbacks = callbacks;
  }

  async mount(
    container: HTMLElement,
    videoId: string,
    volume01: number,
    options: MountYouTubeOptions = {},
  ): Promise<void> {
    const YT = await loadYouTubeIframeApi();
    this.destroy();

    await new Promise<void>((resolve, reject) => {
      const mountEl = document.createElement('div');
      container.innerHTML = '';
      container.appendChild(mountEl);

      this.player = new YT.Player(mountEl, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: options.autoplay ? 1 : 0,
          mute: options.startMuted ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          fs: 0,
          iv_load_policy: 3,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            this.ready = true;
            try {
              const iframe = e.target.getIframe?.();
              if (iframe) {
                iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
                iframe.setAttribute('playsinline', '1');
              }
            } catch {
              // ignore
            }
            if (options.startMuted) {
              try {
                e.target.mute?.();
              } catch {
                // ignore
              }
            } else {
              try {
                e.target.unMute?.();
              } catch {
                // ignore
              }
            }
            e.target.setVolume(Math.round(Math.max(0, Math.min(1, volume01)) * 100));
            if (options.autoplay) {
              try {
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
            resolve();
          },
          onStateChange: (e) => {
            const st = e.data;
            if (st === YT.PlayerState.PLAYING) {
              this.isPlayingState = true;
              this.isBufferingState = false;
              this.callbacks.onStateChange?.('playing');
            } else if (st === YT.PlayerState.BUFFERING) {
              this.isBufferingState = true;
              this.callbacks.onStateChange?.('buffering');
            } else if (st === YT.PlayerState.PAUSED) {
              this.isPlayingState = false;
              this.isBufferingState = false;
              this.callbacks.onStateChange?.('paused');
            } else if (st === YT.PlayerState.ENDED) {
              this.isPlayingState = false;
              this.isBufferingState = false;
              this.callbacks.onStateChange?.('ended');
            }
          },
          onError: (e) => {
            this.isPlayingState = false;
            this.isBufferingState = false;
            this.callbacks.onError?.(e.data);
            if (!this.ready) reject(new Error(`Erro no playback (${e.data})`));
          },
        },
      });
    });
  }

  play(fromSec?: number, volume01?: number): void {
    if (!this.player || !this.ready) return;
    try {
      this.player.unMute?.();
      if (volume01 !== undefined) {
        this.player.setVolume(Math.round(Math.max(0, Math.min(1, volume01)) * 100));
      }
    } catch {
      // ignore
    }
    if (fromSec !== undefined) {
      this.player.seekTo(Math.max(0, fromSec), true);
    }
    this.player.playVideo();
  }

  getPlayerState(): number {
    if (!this.player || !this.ready) return -1;
    try {
      return this.player.getPlayerState();
    } catch {
      return -1;
    }
  }

  pause(): void {
    if (!this.player || !this.ready) return;
    this.player.pauseVideo();
  }

  stop(): void {
    if (!this.player || !this.ready) return;
    this.player.stopVideo();
    this.isPlayingState = false;
    this.isBufferingState = false;
  }

  setVolume(volume01: number): void {
    if (!this.player || !this.ready) return;
    this.player.setVolume(Math.round(Math.max(0, Math.min(1, volume01)) * 100));
  }

  getCurrentTime(): number {
    if (!this.player || !this.ready) return 0;
    const t = this.player.getCurrentTime();
    return Number.isFinite(t) && t >= 0 ? t : 0;
  }

  getDuration(): number | null {
    if (!this.player || !this.ready) return null;
    const d = this.player.getDuration();
    return Number.isFinite(d) && d > 1 ? d : null;
  }

  get isReady(): boolean {
    return this.ready;
  }

  get playing(): boolean {
    return this.isPlayingState;
  }

  get buffering(): boolean {
    return this.isBufferingState;
  }

  destroy(): void {
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // ignore
      }
      this.player = null;
    }
    this.ready = false;
    this.isPlayingState = false;
    this.isBufferingState = false;
  }
}
