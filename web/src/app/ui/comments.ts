import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, Comment } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { Session, Toast } from '../core/stores';
import { Icon } from './icon';

/**
 * Threaded comments (one reply level). Signed-in users publish instantly; guest comments
 * go to the moderation queue and the author sees a "waiting for review" toast.
 */
@Component({
  selector: 'app-comments',
  imports: [FormsModule, RouterLink, NgTemplateOutlet, TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <ng-template #form let-parent="parent">
        <form class="space-y-2" (ngSubmit)="submit(parent)">
          @if (!session.user()) {
            <input class="field" name="name" [(ngModel)]="name" maxlength="40" required [placeholder]="'cm.name' | t" [attr.aria-label]="'cm.name' | t" />
          }
          <!-- honeypot: humans never see or fill this -->
          <input class="hidden" name="website" tabindex="-1" autocomplete="off" [(ngModel)]="website" aria-hidden="true" />
          <textarea
            class="field min-h-24 resize-y"
            name="body"
            [(ngModel)]="text"
            maxlength="2000"
            required
            [placeholder]="'cm.placeholder' | t"
            [attr.aria-label]="'cm.placeholder' | t"
          ></textarea>
          <div class="flex flex-wrap items-center gap-3">
            <button class="btn" [disabled]="busy() || !text.trim() || (!session.user() && name.trim().length < 2)">
              <app-icon name="send" [size]="15" /> {{ 'cm.post' | t }}
            </button>
            @if (parent) {
              <button type="button" class="btn-ghost" (click)="replyTo.set(null)">{{ 'cm.cancel' | t }}</button>
            }
            @if (!session.user()) {
              <p class="text-xs text-ink-mute">
                {{ 'cm.guestNote' | t }} <a routerLink="/login" class="link">{{ 'cm.loginNote' | t }}</a>
              </p>
            }
          </div>
        </form>
      </ng-template>

      @if (!replyTo()) {
        <ng-container *ngTemplateOutlet="form; context: { parent: null }" />
      }

      <ol class="space-y-5">
        @for (c of roots(); track c.id) {
          <li>
            <ng-container *ngTemplateOutlet="one; context: { c: c }" />
            @if (children()[c.id]?.length || replyTo() === c.id) {
              <ol class="ml-5 mt-4 space-y-4 border-l-2 border-line pl-4">
                @for (r of children()[c.id]; track r.id) {
                  <li><ng-container *ngTemplateOutlet="one; context: { c: r }" /></li>
                }
                @if (replyTo() === c.id) {
                  <li><ng-container *ngTemplateOutlet="form; context: { parent: c.id }" /></li>
                }
              </ol>
            }
          </li>
        } @empty {
          @if (loaded()) {
            <li class="text-sm text-ink-mute">{{ 'cm.empty' | t }}</li>
          }
        }
      </ol>

      <ng-template #one let-c="c">
        <article class="group">
          <header class="flex flex-wrap items-center gap-2 text-sm">
            <span class="grid h-7 w-7 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{{ c.name.slice(0, 1).toUpperCase() }}</span>
            <span class="font-semibold text-ink">{{ c.name }}</span>
            @if (c.isAdmin) {
              <span class="chip !py-0">{{ 'cm.admin' | t }}</span>
            } @else if (c.verified) {
              <span class="text-[11px] text-ink-mute">· {{ 'cm.verified' | t }}</span>
            }
            <time class="text-xs text-ink-mute" [attr.datetime]="iso(c.createdAt)">{{ i18n.ago(c.createdAt) }}</time>
            @if (c.status === 'pending') {
              <span class="chip !bg-amber-500/15 !py-0 !text-amber-600 dark:!text-amber-400">{{ 'cm.pending' | t }}</span>
            }
          </header>
          <p class="mt-1.5 whitespace-pre-wrap break-words pl-9 text-[0.95rem] leading-relaxed">{{ c.body }}</p>
          <div class="mt-1 flex gap-3 pl-9 text-xs text-ink-mute">
            @if (!c.parentId) {
              <button class="inline-flex items-center gap-1 hover:text-accent" (click)="replyTo.set(c.id)"><app-icon name="reply" [size]="13" /> {{ 'cm.reply' | t }}</button>
            }
            @if (c.isMine || session.isAdmin()) {
              <!-- Inline confirm instead of window.confirm(): native dialogs are blocked or auto-dismissed
                   in some browsers/webviews, which silently cancelled the delete. -->
              @if (confirmId() === c.id) {
                <span class="inline-flex items-center gap-2" role="group" [attr.aria-label]="'cm.confirmDelete' | t">
                  <span>{{ 'cm.confirmDelete' | t }}</span>
                  <button class="inline-flex items-center gap-1 font-semibold text-red-500 hover:underline" [disabled]="busy()" (click)="remove(c)">
                    <app-icon name="trash" [size]="13" /> {{ 'cm.delete' | t }}
                  </button>
                  <button class="hover:text-accent" (click)="confirmId.set(null)">{{ 'cm.cancel' | t }}</button>
                </span>
              } @else {
                <button class="inline-flex items-center gap-1 hover:text-red-500" (click)="confirmId.set(c.id)"><app-icon name="trash" [size]="13" /> {{ 'cm.delete' | t }}</button>
              }
            }
          </div>
        </article>
      </ng-template>
    </div>
  `,
})
export class Comments {
  thread = input.required<string>();
  private api = inject(Api);
  private toast = inject(Toast);
  session = inject(Session);
  i18n = inject(I18n);

  comments = signal<Comment[]>([]);
  loaded = signal(false);
  busy = signal(false);
  replyTo = signal<string | null>(null);
  /** Comment awaiting an inline "really delete?" confirmation. */
  confirmId = signal<string | null>(null);
  text = '';
  name = '';
  website = '';

  roots = computed(() => this.comments().filter((c) => !c.parentId).reverse());
  children = computed(() => {
    const m: Record<string, Comment[]> = {};
    for (const c of this.comments()) if (c.parentId) (m[c.parentId] ??= []).push(c);
    return m;
  });

  private lastLoadedKey = '';

  constructor() {
    effect(() => {
      const uid = this.session.user()?.id ?? '';
      const thread = this.thread();
      const key = `${thread}|${uid}`;
      if (key === this.lastLoadedKey) return;
      this.lastLoadedKey = key;
      this.load(thread);
    });
  }

  async load(thread: string) {
    try {
      this.comments.set((await this.api.comments(thread)).comments);
    } catch {
      /* comments are optional */
    } finally {
      this.loaded.set(true);
    }
  }

  iso = (t: number) => new Date(t).toISOString();

  async submit(parentId: string | null) {
    this.busy.set(true);
    try {
      const r = await this.api.addComment({ thread: this.thread(), body: this.text, parentId, name: this.name || undefined, website: this.website || undefined });
      if (r.status === 'approved') {
        this.toast.ok('cm.posted');
        if (r.comment) this.comments.update((cs) => [...cs, r.comment!]);
      } else {
        this.toast.info('cm.queued');
      }
      this.text = '';
      this.replyTo.set(null);
    } catch (e) {
      this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async remove(c: Comment) {
    this.busy.set(true);
    try {
      await this.api.deleteComment(c.id);
      this.comments.update((cs) => cs.filter((x) => x.id !== c.id && x.parentId !== c.id));
      this.confirmId.set(null);
      this.toast.ok('cm.deleted');
    } catch (e) {
      this.toast.error(e);
    } finally {
      this.busy.set(false);
    }
  }
}
