import { Injectable, signal } from '@angular/core';
import type { MusicEngine } from './music-engine';

/** Thin wrapper that lazy-loads the Web Audio synth engine only when the visitor plays music. */
@Injectable({ providedIn: 'root' })
export class Music {
  readonly playing = signal(false);
  private engine?: MusicEngine;

  async toggle() {
    if (this.playing()) this.stop();
    else await this.start();
  }

  async start() {
    if (this.playing()) return;
    if (!this.engine) {
      const { MusicEngine } = await import('./music-engine');
      this.engine = new MusicEngine();
    }
    await this.engine.start();
    this.playing.set(true);
  }

  stop() {
    if (!this.engine || !this.playing()) return;
    this.engine.stop();
    this.playing.set(false);
  }
}
