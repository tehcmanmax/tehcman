import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { I18n } from './i18n';
import type { MusicEngine } from './music-engine';
import { Toast } from './stores';

interface Playback {
  context: AudioContext;
  cancelStart?: () => void;
  engine?: MusicEngine;
  closeTimer?: number;
}

@Injectable({ providedIn: 'root' })
export class Music {
  private readonly toast = inject(Toast);
  private readonly i18n = inject(I18n);
  private playback?: Playback;
  readonly pending = signal(false);
  readonly playing = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.release());
  }

  async toggle() {
    if (this.playing() || this.pending()) this.stop();
    else await this.start();
  }

  async start() {
    const current = this.playback;
    if (current) {
      if (current.closeTimer !== undefined && current.engine) {
        window.clearTimeout(current.closeTimer);
        current.closeTimer = undefined;
        current.engine.fade(true);
        this.playing.set(true);
      }
      return;
    }
    let context: AudioContext;
    try {
      context = new AudioContext();
    } catch {
      this.unavailable();
      return;
    }

    const playback: Playback = { context };
    this.playback = playback;
    this.pending.set(true);
    let timeout: number | undefined;
    try {
      // Mobile browsers need resume() in the original gesture, before the lazy import resolves.
      const ready = Promise.all([context.resume(), import('./music-engine')]);
      // Some browsers leave resume() pending indefinitely when playback is blocked.
      const cancelled = new Promise<never>((_, reject) => {
        playback.cancelStart = reject;
        timeout = window.setTimeout(reject, 5000);
      });
      const [, { MusicEngine }] = await Promise.race([ready, cancelled]);
      if (this.playback !== playback) return;
      playback.cancelStart = undefined;
      if (context.state !== 'running') throw new Error('Audio unavailable');
      playback.engine = new MusicEngine(context);
      playback.engine.start();
      context.onstatechange = () => {
        if (this.playback !== playback || context.state === 'running') return;
        if (this.playing()) this.unavailable();
        else this.release();
      };
      this.pending.set(false);
      this.playing.set(true);
    } catch {
      // A later tap can cancel or replace this request while the synth loads.
      if (this.playback === playback) this.unavailable();
    } finally {
      window.clearTimeout(timeout);
    }
  }

  stop() {
    const playback = this.playback;
    if (!playback || playback.closeTimer !== undefined) return;
    if (!playback.engine || playback.context.state !== 'running') return this.release();

    // Switch the theme now, keeping the same synth alive through the fade.
    this.playing.set(false);
    playback.engine.fade(false);
    playback.closeTimer = window.setTimeout(() => this.release(), playback.engine.fadeSeconds * 1000);
  }

  private release() {
    const playback = this.playback;
    if (!playback) return;
    this.playback = undefined;
    window.clearTimeout(playback.closeTimer);
    this.pending.set(false);
    this.playing.set(false);
    playback.cancelStart?.();
    playback.engine?.stop();
    playback.context.onstatechange = null;
    // Closing releases the whole graph, including the looping crackle and filter oscillator.
    if (playback.context.state !== 'closed') void playback.context.close().catch(() => {});
  }

  private unavailable() {
    this.release();
    this.toast.raw(
      'error',
      this.i18n.isDe()
        ? 'Radio nicht verfügbar. Bitte erlaube Ton im Browser und versuche es erneut.'
        : 'Radio is unavailable. Allow sound in your browser and try again.',
    );
  }
}
