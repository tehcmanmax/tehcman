import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, inject, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { Music } from '../core/music';
import { Prefs, Site, Theme } from '../core/stores';

type Line = { kind: 'in' | 'out' | 'hello' | 'muted'; text: string };

const GREETINGS = [
  'Hello! I’m Max.',
  'Cześć! Jestem Max.',
  'Привіт! Я Макс.',
  'Hallo! Ich bin Max.',
  'Ciao! Sono Max.',
  'Salut ! Je suis Max.',
];

/**
 * Interactive intro: a terminal that types the old tehcman.com greeting, cycles "hello" through
 * the languages I speak, then takes commands. Shown on the first visit; reopen with ` or the >_ button.
 */
@Component({
  selector: 'app-intro',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-[100] flex items-center justify-center bg-[#05080f]/95 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Intro terminal"
      (click)="focus()"
    >
      <div class="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#0b1222] shadow-2xl">
        <div class="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <span class="h-3 w-3 rounded-full bg-[#ff5f57]"></span>
          <span class="h-3 w-3 rounded-full bg-[#febc2e]"></span>
          <span class="h-3 w-3 rounded-full bg-[#28c840]"></span>
          <span class="ml-3 font-mono text-xs text-slate-400">max&#64;tehcman: ~</span>
          <button class="ml-auto rounded-md px-2 py-1 font-mono text-xs text-slate-400 hover:bg-white/10 hover:text-white" (click)="close(); $event.stopPropagation()">
            {{ 'intro.skip' | t }} ⎋
          </button>
        </div>
        <div #screen class="h-[min(26rem,70dvh)] overflow-y-auto p-5 font-mono text-sm leading-relaxed text-slate-300">
          @for (l of lines(); track $index) {
            @switch (l.kind) {
              @case ('in') {
                <div class="flex items-baseline gap-2"><span class="text-[#5eead4]">➜</span><span class="text-sky-300">~</span><span>{{ l.text }}</span></div>
              }
              @case ('hello') {
                <div class="my-3 text-2xl font-bold text-white sm:text-3xl">{{ l.text }}</div>
              }
              @case ('muted') {
                <div class="text-slate-500">{{ l.text }}</div>
              }
              @default {
                <div class="whitespace-pre-wrap">{{ l.text }}</div>
              }
            }
          }
          @if (typing()) {
            <div class="flex items-baseline gap-2"><span class="text-[#5eead4]">➜</span><span class="text-sky-300">~</span><span>{{ typed() }}<span class="animate-blink">▋</span></span></div>
          } @else {
            <form class="flex items-center gap-2" (submit)="run($event)">
              <span class="text-[#5eead4]">➜</span> <span class="text-sky-300">~</span>
              <input
                #input
                class="flex-1 bg-transparent text-white caret-[#5eead4] outline-none"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                aria-label="Command"
                (keydown)="history($event)"
              />
            </form>
          }
        </div>
      </div>
    </div>
  `,
})
export class Intro implements OnInit, OnDestroy {
  closed = output<void>();
  private i18n = inject(I18n);
  private router = inject(Router);
  private theme = inject(Theme);
  private music = inject(Music);
  private prefs = inject(Prefs);
  private site = inject(Site);
  private screen = viewChild<ElementRef<HTMLElement>>('screen');
  private input = viewChild<ElementRef<HTMLInputElement>>('input');

  lines = signal<Line[]>([]);
  typing = signal(true);
  typed = signal('');
  private timers: number[] = [];
  private hist: string[] = [];
  private histIdx = 0;
  private helloTimer?: number;

  ngOnInit() {
    document.addEventListener('keydown', this.esc);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cmd = 'System.out.println(greetings);';
    if (reduce) {
      this.finishTyping(cmd);
      return;
    }
    [...cmd].forEach((_, i) => this.timers.push(window.setTimeout(() => this.typed.set(cmd.slice(0, i + 1)), 300 + i * 45)));
    this.timers.push(window.setTimeout(() => this.finishTyping(cmd), 300 + cmd.length * 45 + 250));
  }

  ngOnDestroy() {
    this.timers.forEach(clearTimeout);
    clearInterval(this.helloTimer);
    document.removeEventListener('keydown', this.esc);
  }

  private esc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') this.close();
  };

  private finishTyping(cmd: string) {
    this.typing.set(false);
    this.lines.set([
      { kind: 'muted', text: 'Last login: ' + new Date().toUTCString() + ' on ttys001' },
      { kind: 'in', text: cmd },
      { kind: 'hello', text: GREETINGS[0] },
      { kind: 'out', text: this.site.s()['tagline'] ? this.i18n.loc(this.site.s(), 'tagline') : '' },
      { kind: 'muted', text: this.i18n.t('intro.hint') },
    ]);
    let i = 0;
    this.helloTimer = window.setInterval(() => {
      i = (i + 1) % GREETINGS.length;
      this.lines.update((ls) => ls.map((l) => (l.kind === 'hello' ? { ...l, text: GREETINGS[i] } : l)));
    }, 1400);
    this.focus();
  }

  focus() {
    setTimeout(() => this.input()?.nativeElement.focus(), 0);
  }

  history(e: KeyboardEvent) {
    const el = e.target as HTMLInputElement;
    if (e.key === 'ArrowUp' && this.hist.length) {
      this.histIdx = Math.max(0, this.histIdx - 1);
      el.value = this.hist[this.histIdx];
      e.preventDefault();
    } else if (e.key === 'ArrowDown' && this.hist.length) {
      this.histIdx = Math.min(this.hist.length, this.histIdx + 1);
      el.value = this.hist[this.histIdx] ?? '';
      e.preventDefault();
    } else if (e.key === 'Tab') {
      const all = ['about', 'experience', 'projects', 'blog', 'contact', 'cv', 'theme', 'lang', 'music', 'live', 'github', 'clear', 'exit', 'help', 'whoami'];
      const hit = all.find((c) => c.startsWith(el.value.trim()));
      if (hit) el.value = hit;
      e.preventDefault();
    }
  }

  run(e: Event) {
    e.preventDefault();
    const el = this.input()!.nativeElement;
    const raw = el.value.trim();
    el.value = '';
    if (!raw) return this.close();
    this.hist.push(raw);
    this.histIdx = this.hist.length;
    const [cmd, arg] = raw.toLowerCase().split(/\s+/);
    const out = (text: string, kind: Line['kind'] = 'out') => this.lines.update((ls) => [...ls, { kind, text }]);
    this.lines.update((ls) => [...ls, { kind: 'in', text: raw }]);
    const go = (path: string, fragment?: string) => {
      this.close();
      this.router.navigate([path], { fragment });
    };
    const s = this.site.s();
    switch (cmd) {
      case 'help':
      case '?':
        out(this.i18n.t('intro.help'));
        break;
      case 'whoami':
      case 'about':
        if (cmd === 'whoami') out(`${s['name'] ?? 'Max'} — ${this.i18n.loc(s, 'role')}, ${this.i18n.loc(s, 'location')}`);
        else go('/', 'about');
        break;
      case 'experience':
      case 'projects':
      case 'contact':
        go('/', cmd);
        break;
      case 'blog':
      case 'writing':
        go('/blog');
        break;
      case 'cv':
        if (this.site.content()?.hasCv) window.open('/api/cv', '_blank');
        else go('/', 'experience');
        break;
      case 'github':
        window.open(`https://github.com/${s['github_user'] ?? 'tehcmanmax'}`, '_blank', 'noopener');
        break;
      case 'theme':
        out(this.theme.toggle() ? 'dark' : 'light');
        break;
      case 'lang':
        this.i18n.set(arg === 'de' || (!arg && this.i18n.lang() === 'en') ? 'de' : 'en');
        out(this.i18n.lang());
        break;
      case 'music':
        this.music.toggle().then(() => {
          this.prefs.music.set(this.music.playing());
          out(this.music.playing() ? '♪ on' : '♪ off');
        });
        break;
      case 'live':
        this.prefs.live.set(!this.prefs.live.get());
        out(this.prefs.live.get() ? 'live: on' : 'live: off');
        break;
      case 'clear':
        this.lines.set([]);
        break;
      case 'sudo':
      case 'rm':
        out(this.i18n.t('intro.sudo'));
        break;
      case 'exit':
      case 'q':
      case 'quit':
      case 'enter':
        this.close();
        break;
      default:
        out(this.i18n.t('intro.unknown', { cmd }));
    }
    setTimeout(() => {
      const sc = this.screen()?.nativeElement;
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
  }

  close() {
    try {
      localStorage.setItem('intro-seen', '1');
    } catch {}
    this.closed.emit();
  }
}
