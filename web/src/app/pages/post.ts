import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { Api, Post } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { MdPipe, RouterLinks, readingMinutes } from '../core/markdown';
import { Comments } from '../ui/comments';
import { Footer } from '../ui/chrome';
import { Icon } from '../ui/icon';

// Isolated in its own lazy chunk so marked + DOMPurify (~90 KB) only loads on blog post pages.
@Component({
  selector: 'app-post',
  imports: [RouterLink, TPipe, MdPipe, RouterLinks, Icon, Comments, Footer],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-3xl px-6 py-14 sm:py-20">
      <a routerLink="/blog" class="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-accent">
        <app-icon name="arrow-left" [size]="15" /> {{ 'blog.back' | t }}
      </a>
      @if (post(); as p) {
        <article class="mt-8">
          @if (p.status === 'draft') {
            <p class="chip mb-3 !bg-amber-500/15 !text-amber-600">draft</p>
          }
          <h1 class="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{{ i18n.loc(p, 'title') }}</h1>
          <p class="mt-4 flex flex-wrap items-center gap-4 text-sm text-ink-mute">
            <time>{{ i18n.date(p.publishedAt ?? p.updatedAt) }}</time>
            <span class="inline-flex items-center gap-1"><app-icon name="clock" [size]="14" /> {{ minutes() }} {{ 'blog.min' | t }}</span>
            <span class="inline-flex items-center gap-1"><app-icon name="eye" [size]="14" /> {{ views() ?? p.views }} {{ 'blog.views' | t }}</span>
          </p>
          <div class="prose-site mt-10 text-[1.05rem]" routerLinks [innerHTML]="i18n.loc(p, 'body') | md"></div>
          @if (p.tags.length) {
            <p class="mt-8 flex flex-wrap gap-2">
              @for (t of p.tags; track t) {
                <span class="chip">#{{ t }}</span>
              }
            </p>
          }
        </article>
        <section class="mt-16 border-t border-line pt-10" aria-label="Comments">
          <h2 class="section-title mb-6">{{ 'cm.title' | t }}</h2>
          <app-comments [thread]="'post:' + p.slug" />
        </section>
      } @else if (missing()) {
        <p class="mt-10">{{ 'nf.text' | t }}</p>
      } @else {
        <p class="mt-10 text-ink-mute">{{ 'misc.loading' | t }}</p>
      }
      <app-footer />
    </main>
  `,
})
export class PostPage {
  slug = input.required<string>();
  private api = inject(Api);
  private title = inject(Title);
  i18n = inject(I18n);
  post = signal<Post | null>(null);
  views = signal<number | null>(null);
  missing = signal(false);
  minutes = computed(() => readingMinutes(this.i18n.loc(this.post(), 'body')));

  constructor() {
    effect(() => {
      const slug = this.slug();
      this.post.set(null);
      this.missing.set(false);
      this.api
        .postBySlug(slug)
        .then((r) => {
          this.post.set(r.post);
          this.title.setTitle(`${r.post.title} — Max`);
          if (r.post.status === 'published' && !document.querySelector('meta[name=preview][content=read-only]')) this.api.view(slug).then((v) => this.views.set(v.views)).catch(() => {});
        })
        .catch(() => this.missing.set(true));
    });
  }
}
