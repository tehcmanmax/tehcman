import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18n } from './i18n';
import { Music } from './music';
import { Toast } from './stores';

// Exercise the real synth and scheduler behind a minimal Web Audio device.
function node() {
  const param = {
    value: 0,
    setTargetAtTime() {},
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime() {},
  };
  return {
    frequency: { ...param },
    Q: { ...param },
    gain: { ...param },
    connect: (target: unknown) => target,
    start: vi.fn(),
    stop: vi.fn(),
  };
}

class AudioDevice {
  static opened: AudioDevice[] = [];
  state = 'running';
  currentTime = 0;
  sampleRate = 8000;
  onstatechange?: () => void;
  constructor() {
    AudioDevice.opened.push(this);
  }
  resume = vi.fn(async () => {});
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  createGain = vi.fn(node);
  createBiquadFilter = node;
  createBuffer = (_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  });
  createOscillator = vi.fn(node);
  createBufferSource = vi.fn(node);
}

describe('Radio', () => {
  let music: Music;
  let toast: Toast;

  beforeEach(() => {
    vi.useFakeTimers();
    AudioDevice.opened = [];
    vi.stubGlobal('AudioContext', AudioDevice);
    music = TestBed.inject(Music);
    toast = TestBed.inject(Toast);
    TestBed.inject(I18n).lang.set('en');
  });

  afterEach(() => {
    music.stop();
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stays silent until a gesture, resumes synchronously and stops all audio work', async () => {
    expect(music.playing()).toBe(false);
    expect(AudioDevice.opened).toHaveLength(0);
    const started = music.toggle();
    const [context] = AudioDevice.opened;
    expect(context.resume).toHaveBeenCalledOnce();
    expect(music.pending()).toBe(true);
    expect(music.playing()).toBe(false);
    await music.start();
    await started;
    await music.start();
    expect(AudioDevice.opened).toHaveLength(1);
    expect(music.pending()).toBe(false);
    expect(music.playing()).toBe(true);
    expect(context.createBufferSource.mock.results[0].value.start).toHaveBeenCalledOnce();
    expect(context.createOscillator.mock.calls.length).toBeGreaterThan(1);
    expect(vi.getTimerCount()).toBe(1);
    await music.toggle();
    expect(music.playing()).toBe(false);
    vi.advanceTimersByTime(999);
    expect(context.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(context.close).toHaveBeenCalledOnce();
    expect(music.playing()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fades the entire mix in and out over one second on the audio clock', async () => {
    await music.toggle();
    const [context] = AudioDevice.opened;
    const gain = context.createGain.mock.results[0].value.gain;
    expect(gain.setValueAtTime).toHaveBeenCalledWith(0, 0);
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.32, 1);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.16, expect.closeTo(0.3875, 10));

    context.currentTime = 3;
    gain.value = 0.32;
    music.stop();
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(0.32, 3);
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 4);
    expect(music.playing()).toBe(false);
  });

  it('reverses a fade without a volume jump, duplicate synth or stale close timer', async () => {
    await music.toggle();
    const [context] = AudioDevice.opened;
    const gain = context.createGain.mock.results[0].value.gain;
    context.currentTime = 0.5;
    gain.value = 0.22;
    await music.toggle();
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(0.22, 0.5);
    vi.advanceTimersByTime(250);
    context.currentTime = 0.75;
    gain.value = 0.18;
    await music.toggle();
    expect(gain.cancelScheduledValues).toHaveBeenLastCalledWith(0.75);
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(0.18, 0.75);
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.32, 1.75);
    vi.advanceTimersByTime(1100);
    expect(context.close).not.toHaveBeenCalled();
    expect(AudioDevice.opened).toHaveLength(1);
    expect(music.playing()).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    music.stop();
    vi.advanceTimersByTime(1000);
    expect(context.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels a pending gesture and ignores late completion after a restart', async () => {
    let release!: () => void;
    vi.stubGlobal(
      'AudioContext',
      class extends AudioDevice {
        override resume = vi.fn(
          () =>
            new Promise<void>((resolve) => {
              release = resolve;
            }),
        );
      },
    );
    const first = music.toggle();
    await music.toggle();
    expect(music.pending()).toBe(false);
    expect(AudioDevice.opened[0].close).toHaveBeenCalledOnce();
    vi.stubGlobal('AudioContext', AudioDevice);
    await music.toggle();
    await first;
    release();
    await Promise.resolve();
    expect(AudioDevice.opened[0].createOscillator).not.toHaveBeenCalled();
    expect(AudioDevice.opened[1].resume).toHaveBeenCalledOnce();
    expect(music.playing()).toBe(true);
    expect(toast.items()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('reports unavailable audio in German and permits retry', async () => {
    TestBed.inject(I18n).lang.set('de');
    vi.stubGlobal('AudioContext', undefined);
    await music.toggle();
    expect(music.pending()).toBe(false);
    expect(music.playing()).toBe(false);
    expect(toast.items()[0].summary).toContain('Radio nicht verfügbar');
    vi.stubGlobal('AudioContext', AudioDevice);
    await music.toggle();
    expect(music.playing()).toBe(true);
  });

  it('releases a blocked device and reports failure even if resume never settles', async () => {
    vi.stubGlobal(
      'AudioContext',
      class extends AudioDevice {
        override resume = vi.fn(() => new Promise<void>(() => {}));
      },
    );
    const started = music.toggle();
    await vi.advanceTimersByTimeAsync(5000);
    await started;
    expect(AudioDevice.opened[0].close).toHaveBeenCalledOnce();
    expect(music.playing()).toBe(false);
    expect(music.pending()).toBe(false);
    expect(toast.items()[0].summary).toContain('Radio is unavailable');
  });

  it('handles permission denial without scheduling sound', async () => {
    vi.stubGlobal(
      'AudioContext',
      class extends AudioDevice {
        override resume = vi.fn(async (): Promise<void> => {
          throw new DOMException('Blocked', 'NotAllowedError');
        });
      },
    );
    await music.toggle();
    expect(AudioDevice.opened[0].close).toHaveBeenCalledOnce();
    expect(AudioDevice.opened[0].createOscillator).not.toHaveBeenCalled();
    expect(music.pending()).toBe(false);
    expect(music.playing()).toBe(false);
    expect(toast.items()[0].severity).toBe('error');
  });

  it('resumes scheduling without replaying an entire minute of missed beats', async () => {
    await music.toggle();
    const [context] = AudioDevice.opened;
    context.createBufferSource.mockClear();
    context.currentTime += 60;
    vi.advanceTimersByTime(250);
    expect(context.createBufferSource.mock.calls.length).toBeLessThan(3);
    context.currentTime += 0.2;
    vi.advanceTimersByTime(50);
    expect(context.createBufferSource).toHaveBeenCalled();
  });

  it('cleans up after interrupted playback', async () => {
    await music.toggle();
    const [context] = AudioDevice.opened;
    context.state = 'interrupted';
    context.onstatechange?.();
    expect(context.close).toHaveBeenCalledOnce();
    expect(music.playing()).toBe(false);
    expect(toast.items()).toHaveLength(1);
  });
});
