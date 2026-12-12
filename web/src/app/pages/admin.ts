import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AdminUser, Api, Comment, ContactMsg, Conversation, Item, Message, Note, Post, Stats } from '../core/api';
import { I18n } from '../core/i18n';
import { MdPipe } from '../core/markdown';
import { FULL_EDGE, Photo, THUMB_EDGE, photoUrl, shrinkImage } from '../core/photos';
import { Session, Site, Toast } from '../core/stores';
import { Icon } from '../ui/icon';

type Tab = 'overview' | 'notes' | 'posts' | 'comments' | 'inbox' | 'contacts' | 'content' | 'users';
type NoteView = 'read' | 'edit' | 'split';

const KIND_TEMPLATES: Record<string, object> = {
  experience: { period: '2026 — now', role: '', role_de: '', org: '', url: '', text: '', text_de: '', tags: [] },
  education: { period: '', period_de: '', title: '', title_de: '', org: '', url: '', text: '', text_de: '' },
  project: { name: '', url: '', repo: '', text: '', text_de: '', tags: [] },
  skill: { group: '', group_de: '', items: [] },
  language: { name: '', name_de: '', level: 3, note: '', note_de: '' },
  cert: { name: '', year: '', url: '' },
};

const SETTING_FIELDS: { key: string; label: string; long?: boolean }[] = [
  { key: 'name', label: 'Name' },
  { key: 'short_name', label: 'Short name' },
  { key: 'role', label: 'Role (EN)' },
  { key: 'role_de', label: 'Role (DE)' },
  { key: 'location', label: 'Location (EN)' },
  { key: 'location_de', label: 'Location (DE)' },
  { key: 'tagline', label: 'Tagline (EN)', long: true },
  { key: 'tagline_de', label: 'Tagline (DE)', long: true },
  { key: 'about', label: 'About (EN, markdown)', long: true },
  { key: 'about_de', label: 'About (DE, markdown)', long: true },
  { key: 'github_user', label: 'GitHub username' },
  { key: 'linkedin_url', label: 'LinkedIn URL' },
  { key: 'email_public', label: 'Public email (empty = hidden)' },
  { key: 'donate_url', label: 'Buy-me-a-coffee URL (empty = hidden)' },
  { key: 'tip_btc', label: 'Bitcoin (BTC) tip address (optional)' },
  { key: 'tip_eth', label: 'Ethereum / EVM tip address (optional)' },
  { key: 'tip_sol', label: 'Solana (SOL) tip address (optional)' },
  { key: 'open_to_work', label: 'Open to work (1 / 0)' },
];

/** The CMS: posts, moderation, inbox, contact form, site content, users, live room, CV. */
@Component({
  selector: 'app-admin',
  imports: [FormsModule, RouterLink, MdPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main id="content" class="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-3xl font-extrabold tracking-tight text-ink">Admin</h1>
        <div class="flex gap-2">
          <a routerLink="/account" class="btn-ghost"><app-icon name="user" [size]="15" /> Account</a>
          <button class="btn-ghost" (click)="logout()"><app-icon name="logout" [size]="15" /> Log out</button>
        </div>
      </div>

      <nav class="mb-8 flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1 text-sm" aria-label="Admin sections">
        @for (t of tabs; track t.id) {
          <button
            class="relative inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 font-medium transition"
            [class]="tab() === t.id ? 'bg-accent text-bg' : 'text-ink-soft hover:text-ink'"
            (click)="open(t.id)"
          >
            <app-icon [name]="t.icon" [size]="15" /> {{ t.label }}
            @if (t.badge && t.badge() > 0) {
              <span class="rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{{ t.badge() }}</span>
            }
          </button>
        }
      </nav>

      @switch (tab()) {
        <!-- ============ overview ============ -->
        @case ('overview') {
          @if (stats(); as s) {
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              @for (k of statCards; track k.key) {
                <button class="card p-4 text-left transition hover:border-accent" (click)="k.tab && open(k.tab)">
                  <p class="text-xs font-semibold uppercase tracking-wider text-ink-mute">{{ k.label }}</p>
                  <p class="mt-1 text-3xl font-extrabold text-ink">{{ $any(s)[k.key] }}</p>
                </button>
              }
            </div>
          }
          <div class="mt-8 grid gap-6 md:grid-cols-2">
            <section class="card space-y-3 p-5">
              <h2 class="font-bold text-ink">CV (PDF)</h2>
              <p class="text-sm">{{ site.content()?.hasCv ? 'A CV is uploaded and linked from the home page.' : 'No CV yet. Upload one to show the “Download CV” button.' }}</p>
              <div class="flex flex-wrap gap-2">
                <label class="btn cursor-pointer"><app-icon name="file" [size]="15" /> Upload PDF<input type="file" accept="application/pdf" class="hidden" (change)="uploadCv($event)" /></label>
                @if (site.content()?.hasCv) {
                  <a href="/api/cv" target="_blank" class="btn-ghost">View</a>
                  <button class="btn-ghost !text-red-500" (click)="deleteCv()">Remove</button>
                }
              </div>
            </section>
            <section class="card space-y-3 p-5">
              <h2 class="font-bold text-ink">Live room</h2>
              <p class="text-sm">{{ (stats()?.online ?? 0) === 1 ? '1 person connected right now.' : (stats()?.online ?? 0) + ' people connected right now.' }} Hover a chat message to delete it, or clear the whole history.</p>
              <button class="btn-ghost !text-red-500" (click)="clearChat()"><app-icon name="trash" [size]="15" /> Clear chat history</button>
            </section>
          </div>
        }

        <!-- ============ personal notes (admin-only) ============ -->
        @case ('notes') {
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-xs text-ink-mute">
            <span class="inline-flex items-center gap-1.5 font-medium text-ink">
              <app-icon name="lock" [size]="14" class="text-accent" />
              Private admin notes — visible only to admins ({{ notes().length }})
            </span>
            <div class="flex flex-wrap items-center gap-2">
              <label class="btn-ghost cursor-pointer !py-1 text-xs">
                <app-icon name="upload" [size]="13" /> Import .md
                <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" class="hidden" (change)="importNoteFile($event)" />
              </label>
              <button type="button" class="btn !py-1 text-xs" (click)="newNote()">
                <app-icon name="plus" [size]="13" /> New note
              </button>
            </div>
          </div>

          <div class="grid gap-4 lg:grid-cols-[19rem_1fr]">
            <!-- Sidebar -->
            <aside class="space-y-3">
              <div class="relative">
                <app-icon name="search" [size]="14" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" />
                <input
                  class="field !py-2 !pl-9 text-sm"
                  name="noteQuery"
                  [ngModel]="noteQuery()"
                  (ngModelChange)="noteQuery.set($event)"
                  placeholder="Search notes & tags…"
                />
              </div>

              @if (noteAllTags().length) {
                <div class="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    class="chip cursor-pointer text-[11px]"
                    [class.!bg-accent]="!noteTagFilter()"
                    [class.!text-bg]="!noteTagFilter()"
                    (click)="noteTagFilter.set(null)"
                  >All</button>
                  @for (tg of noteAllTags(); track tg) {
                    <button
                      type="button"
                      class="chip cursor-pointer text-[11px]"
                      [class.!bg-accent]="noteTagFilter() === tg"
                      [class.!text-bg]="noteTagFilter() === tg"
                      (click)="noteTagFilter.set(noteTagFilter() === tg ? null : tg)"
                    >#{{ tg }}</button>
                  }
                </div>
              }

              <ul class="max-h-[38rem] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
                @for (n of filteredNotes(); track n.id) {
                  <li>
                    <button
                      type="button"
                      class="w-full px-4 py-3 text-left transition hover:bg-bg"
                      [class.bg-bg]="activeNote()?.id === n.id"
                      (click)="selectNote(n)"
                    >
                      <p class="flex items-center gap-1.5 text-sm font-semibold text-ink">
                        @if (n.pinned) {
                          <app-icon name="pin" [size]="12" class="text-accent" />
                        }
                        <span class="truncate">{{ n.title }}</span>
                      </p>
                      <p class="mt-1 line-clamp-2 text-xs text-ink-mute">{{ noteSnippet(n.body) }}</p>
                      <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-mute">
                        <span>{{ i18n.ago(n.updatedAt) }}</span>
                        @for (tg of n.tags.slice(0, 3); track tg) {
                          <span class="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent">{{ tg }}</span>
                        }
                      </div>
                    </button>
                  </li>
                } @empty {
                  <li class="px-4 py-6 text-sm text-ink-mute">
                    {{ notes().length ? 'No notes match this filter.' : 'No personal notes yet.' }}
                  </li>
                }
              </ul>
            </aside>

            <!-- Reader / Editor -->
            <section class="card min-h-[32rem] p-5">
              @if (activeNote(); as n) {
                <div class="mb-4 flex flex-wrap items-center gap-2 border-b border-line pb-3">
                  <div class="inline-flex rounded-lg border border-line bg-bg p-0.5 text-xs">
                    <button type="button" class="rounded-md px-2.5 py-1 font-medium" [class]="noteView() === 'read' ? 'bg-accent text-bg' : 'text-ink-soft hover:text-ink'" (click)="noteView.set('read')">Read</button>
                    <button type="button" class="rounded-md px-2.5 py-1 font-medium" [class]="noteView() === 'edit' ? 'bg-accent text-bg' : 'text-ink-soft hover:text-ink'" (click)="noteView.set('edit')">Edit</button>
                    <button type="button" class="hidden rounded-md px-2.5 py-1 font-medium sm:inline-block" [class]="noteView() === 'split' ? 'bg-accent text-bg' : 'text-ink-soft hover:text-ink'" (click)="noteView.set('split')">Split</button>
                  </div>

                  <button
                    type="button"
                    class="icon-btn"
                    [attr.aria-pressed]="n.pinned"
                    [title]="n.pinned ? 'Unpin note' : 'Pin note'"
                    (click)="togglePinNote(n)"
                  >
                    <app-icon name="pin" [size]="15" />
                  </button>
                  <button type="button" class="icon-btn" title="Copy Markdown" (click)="copyNoteMarkdown(n)">
                    <app-icon name="copy" [size]="15" />
                  </button>
                  <button type="button" class="icon-btn" title="Download .md" (click)="downloadNoteMarkdown(n)">
                    <app-icon name="download" [size]="15" />
                  </button>

                  <div class="ml-auto flex items-center gap-2">
                    @if (noteView() !== 'read' || !n.id) {
                      <button type="button" class="btn !py-1.5 text-xs" [disabled]="savingNote()" (click)="saveNote()">
                        <app-icon name="check" [size]="14" /> {{ savingNote() ? 'Saving…' : 'Save' }}
                      </button>
                    }
                    @if (n.id) {
                      <button type="button" class="icon-btn hover:!text-red-500" title="Delete note" (click)="removeNote(n)">
                        <app-icon name="trash" [size]="15" />
                      </button>
                    }
                  </div>
                </div>

                @if (noteView() === 'read') {
                  <div class="mb-4">
                    <h2 class="text-2xl font-extrabold tracking-tight text-ink">{{ n.title }}</h2>
                    <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-mute">
                      @if (n.updatedAt) {
                        <span>Updated {{ i18n.date(n.updatedAt) }} ({{ i18n.ago(n.updatedAt) }})</span>
                      }
                      @for (tg of noteTagList(); track tg) {
                        <span class="chip !py-0 text-[11px]">#{{ tg }}</span>
                      }
                    </div>
                  </div>
                  <article class="prose-site" [innerHTML]="n.body | md"></article>
                } @else {
                  <div class="mb-4 grid gap-3 sm:grid-cols-[1fr_14rem]">
                    <label>
                      <span class="label">Title</span>
                      <input class="field" name="noteTitle" [(ngModel)]="n.title" placeholder="Note title…" required maxlength="200" />
                    </label>
                    <label>
                      <span class="label">Tags (comma separated)</span>
                      <input class="field" name="noteTags" [(ngModel)]="noteTagsText" placeholder="stateris, android, release" />
                    </label>
                  </div>
                  <div class="grid gap-4" [class.xl:grid-cols-2]="noteView() === 'split'">
                    <textarea
                      class="field min-h-[28rem] font-mono text-sm leading-relaxed"
                      name="noteBody"
                      [(ngModel)]="n.body"
                      placeholder="Write Markdown notes here…"
                    ></textarea>
                    @if (noteView() === 'split') {
                      <div class="prose-site max-h-[34rem] overflow-y-auto rounded-xl border border-line bg-bg p-4" [innerHTML]="n.body | md"></div>
                    }
                  </div>
                }
              } @else {
                <div class="grid min-h-[28rem] place-items-center text-center">
                  <div class="space-y-3">
                    <p class="text-sm text-ink-mute">Select a note on the left, import a <code>.md</code> file, or create a new private note.</p>
                    <button type="button" class="btn" (click)="newNote()"><app-icon name="plus" [size]="15" /> New note</button>
                  </div>
                </div>
              }
            </section>
          </div>
        }

        <!-- ============ posts ============ -->
        @case ('posts') {
          @if (editing(); as p) {
            <form class="space-y-4" (ngSubmit)="savePost()">
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="btn-ghost" (click)="editing.set(null)"><app-icon name="arrow-left" [size]="15" /> Back</button>
                <select class="field !w-auto" name="status" [(ngModel)]="p.status">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
                <button class="btn ml-auto"><app-icon name="check" [size]="15" /> Save</button>
                @if (p.id) {
                  <a [routerLink]="['/blog', p.slug]" target="_blank" class="btn-ghost">Preview</a>
                }
              </div>
              <div class="grid gap-4 md:grid-cols-2">
                <label><span class="label">Title (EN)</span><input class="field" name="title" [(ngModel)]="p.title" required (input)="autoSlug(p)" /></label>
                <label><span class="label">Title (DE)</span><input class="field" name="title_de" [(ngModel)]="p.title_de" /></label>
                <label><span class="label">Slug</span><input class="field font-mono" name="slug" [(ngModel)]="p.slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
                <label><span class="label">Tags (comma separated)</span><input class="field" name="tags" [(ngModel)]="tagText" /></label>
                <label><span class="label">Summary (EN)</span><textarea class="field" name="summary" rows="2" [(ngModel)]="p.summary"></textarea></label>
                <label><span class="label">Summary (DE)</span><textarea class="field" name="summary_de" rows="2" [(ngModel)]="p.summary_de"></textarea></label>
              </div>
              <div class="flex gap-2 text-sm">
                <button type="button" class="chip" [class.!bg-accent]="bodyLang() === 'en'" [class.!text-bg]="bodyLang() === 'en'" (click)="bodyLang.set('en')">Body EN</button>
                <button type="button" class="chip" [class.!bg-accent]="bodyLang() === 'de'" [class.!text-bg]="bodyLang() === 'de'" (click)="bodyLang.set('de')">Body DE</button>
              </div>
              <div class="grid gap-4 lg:grid-cols-2">
                @if (bodyLang() === 'en') {
                  <textarea class="field min-h-[28rem] font-mono text-sm" name="body" [(ngModel)]="p.body" placeholder="Markdown…"></textarea>
                  <div class="card prose-site max-h-[28rem] overflow-y-auto p-5" [innerHTML]="p.body | md"></div>
                } @else {
                  <textarea class="field min-h-[28rem] font-mono text-sm" name="body_de" [(ngModel)]="p.body_de" placeholder="Markdown (Deutsch)…"></textarea>
                  <div class="card prose-site max-h-[28rem] overflow-y-auto p-5" [innerHTML]="p.body_de | md"></div>
                }
              </div>
            </form>
          } @else {
            <button class="btn mb-4" (click)="newPost()"><app-icon name="plus" [size]="15" /> New post</button>
            <ul class="divide-y divide-line rounded-xl border border-line bg-surface">
              @for (p of posts(); track p.id) {
                <li class="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span class="chip" [class.!bg-amber-500/15]="p.status === 'draft'" [class.!text-amber-600]="p.status === 'draft'">{{ p.status }}</span>
                  <button class="font-semibold text-ink hover:text-accent" (click)="edit(p)">{{ p.title }}</button>
                  <span class="text-xs text-ink-mute">/{{ p.slug }} · {{ p.views }} views</span>
                  <span class="ml-auto flex gap-1">
                    <button class="icon-btn" (click)="edit(p)" aria-label="Edit"><app-icon name="pen" [size]="15" /></button>
                    <button class="icon-btn hover:!text-red-500" (click)="removePost(p)" aria-label="Delete"><app-icon name="trash" [size]="15" /></button>
                  </span>
                </li>
              } @empty {
                <li class="px-4 py-6 text-sm text-ink-mute">No posts.</li>
              }
            </ul>
          }
        }

        <!-- ============ comments ============ -->
        @case ('comments') {
          <div class="mb-4 flex gap-2">
            <button class="chip" [class.!bg-accent]="onlyPending()" [class.!text-bg]="onlyPending()" (click)="onlyPending.set(true); loadComments()">Pending</button>
            <button class="chip" [class.!bg-accent]="!onlyPending()" [class.!text-bg]="!onlyPending()" (click)="onlyPending.set(false); loadComments()">All</button>
          </div>
          <ul class="space-y-3">
            @for (c of comments(); track c.id) {
              <li class="card p-4">
                <p class="text-xs text-ink-mute">
                  <strong class="text-ink">{{ c.name }}</strong> {{ c.verified ? '(member)' : '(guest)' }} on <code>{{ c.thread }}</code> · {{ i18n.ago(c.createdAt) }} ·
                  <span [class.text-amber-500]="c.status === 'pending'">{{ c.status }}</span>
                </p>
                <p class="mt-2 whitespace-pre-wrap text-sm">{{ c.body }}</p>
                <div class="mt-3 flex gap-2">
                  @if (c.status === 'pending') {
                    <button class="btn !py-1.5" (click)="approve(c)"><app-icon name="check" [size]="14" /> Approve</button>
                  }
                  <button class="btn-ghost !py-1.5 !text-red-500" (click)="removeComment(c)"><app-icon name="trash" [size]="14" /> Delete</button>
                </div>
              </li>
            } @empty {
              <li class="text-sm text-ink-mute">Nothing here. 🎉</li>
            }
          </ul>
        }

        <!-- ============ inbox (DMs) ============ -->
        @case ('inbox') {
          <div class="grid gap-4 md:grid-cols-[18rem_1fr]">
            <ul class="max-h-[32rem] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
              @for (c of conversations(); track c.userId) {
                <li>
                  <button class="w-full px-4 py-3 text-left transition hover:bg-bg" [class.bg-bg]="convUser()?.id === c.userId" (click)="openConv(c.userId)">
                    <p class="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
                      <span class="truncate">{{ c.name }}</span>
                      @if (c.unread) {
                        <span class="rounded-full bg-accent px-1.5 text-[10px] text-bg">{{ c.unread }}</span>
                      }
                    </p>
                    <p class="truncate text-xs text-ink-mute">{{ c.lastBody }}</p>
                  </button>
                </li>
              } @empty {
                <li class="px-4 py-6 text-sm text-ink-mute">No messages yet.</li>
              }
            </ul>
            <section class="card flex min-h-[24rem] flex-col">
              @if (convUser(); as u) {
                <header class="border-b border-line px-4 py-3">
                  <p class="font-semibold text-ink">{{ u.name }}</p>
                  <a class="text-xs text-ink-mute hover:text-accent" [href]="'mailto:' + u.email">{{ u.email }}</a>
                </header>
                <ol class="flex-1 space-y-3 overflow-y-auto p-4">
                  @for (m of convMessages(); track m.id) {
                    <li class="flex" [class.justify-end]="m.fromAdmin">
                      <div class="max-w-[80%] rounded-2xl px-4 py-2 text-sm" [class]="m.fromAdmin ? 'bg-accent text-bg' : 'bg-bg text-ink'">
                        <p class="whitespace-pre-wrap">{{ m.body }}</p>
                        <p class="mt-1 text-[10px] opacity-70">{{ i18n.ago(m.createdAt) }}{{ m.fromAdmin && m.readAt ? ' · seen' : '' }}</p>
                      </div>
                    </li>
                  }
                </ol>
                <form class="flex gap-2 border-t border-line p-3" (ngSubmit)="sendReply()">
                  <input class="field" name="reply" [(ngModel)]="replyText" placeholder="Reply…" />
                  <button class="btn" [disabled]="!replyText.trim()"><app-icon name="send" [size]="15" /></button>
                </form>
              } @else {
                <p class="m-auto text-sm text-ink-mute">Pick a conversation.</p>
              }
            </section>
          </div>
        }

        <!-- ============ contact form ============ -->
        @case ('contacts') {
          <ul class="space-y-3">
            @for (c of contacts(); track c.id) {
              <li class="card p-4" [class.opacity-60]="c.handled">
                <p class="text-sm">
                  <strong class="text-ink">{{ c.name }}</strong> · <a class="link" [href]="'mailto:' + c.email + '?subject=Re: your message on tehcman'">{{ c.email }}</a> ·
                  <span class="text-xs text-ink-mute">{{ i18n.ago(c.createdAt) }}</span>
                </p>
                <p class="mt-2 whitespace-pre-wrap text-sm">{{ c.message }}</p>
                <div class="mt-3 flex gap-2">
                  <button class="btn-ghost !py-1.5" (click)="toggleHandled(c)"><app-icon name="check" [size]="14" /> {{ c.handled ? 'Mark open' : 'Mark handled' }}</button>
                  <button class="btn-ghost !py-1.5 !text-red-500" (click)="removeContact(c)"><app-icon name="trash" [size]="14" /> Delete</button>
                </div>
              </li>
            } @empty {
              <li class="text-sm text-ink-mute">No contact form messages.</li>
            }
          </ul>
        }

        <!-- ============ site content ============ -->
        @case ('content') {
          <section class="card mb-8 p-5">
            <h2 class="mb-4 font-bold text-ink">Profile &amp; settings</h2>
            <form class="grid gap-4 md:grid-cols-2" (ngSubmit)="saveSettings()">
              @for (f of settingFields; track f.key) {
                <label [class.md:col-span-2]="f.long">
                  <span class="label">{{ f.label }}</span>
                  @if (f.long) {
                    <textarea class="field font-mono text-sm" rows="4" [name]="f.key" [(ngModel)]="settings[f.key]"></textarea>
                  } @else {
                    <input class="field" [name]="f.key" [(ngModel)]="settings[f.key]" />
                  }
                </label>
              }
              <div class="md:col-span-2"><button class="btn"><app-icon name="check" [size]="15" /> Save settings</button></div>
            </form>
          </section>

          <section class="card mb-8 p-5">
            <div class="mb-4 flex flex-wrap items-start gap-3">
              <div class="mr-auto max-w-xl">
                <h2 class="font-bold text-ink">Photos</h2>
                <p class="mt-1 text-xs leading-relaxed text-ink-mute">
                  Shown in “Away from the keyboard” on the home page, in sort order. Images are resized in your browser
                  (max {{ fullEdge }} px) and their EXIF/GPS data is stripped before upload.
                </p>
              </div>
              <label class="btn cursor-pointer" [class.pointer-events-none]="!!uploading()" [class.opacity-60]="!!uploading()">
                <app-icon name="upload" [size]="15" /> {{ uploading() || 'Add photos' }}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" multiple class="hidden" (change)="addPhotos($event)" />
              </label>
            </div>
            <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              @for (p of photos(); track p.id) {
                <li class="rounded-xl border border-line p-3">
                  <img [src]="thumbUrl(p)" class="mb-3 aspect-[4/3] w-full rounded-lg bg-bg object-cover" [alt]="p.data.place || 'Photo'" loading="lazy" />
                  <div class="grid grid-cols-2 gap-2">
                    <input class="field !py-1.5 text-sm" placeholder="Place (EN)" aria-label="Place (EN)" [(ngModel)]="pd(p).place" [name]="'pl' + p.id" />
                    <input class="field !py-1.5 text-sm" placeholder="Place (DE)" aria-label="Place (DE)" [(ngModel)]="pd(p).place_de" [name]="'pld' + p.id" />
                    <input class="field !py-1.5 text-sm" placeholder="When, e.g. Aug 2025" aria-label="Date" [(ngModel)]="pd(p).date" [name]="'dt' + p.id" />
                    <input class="field !py-1.5 text-sm" type="number" aria-label="Sort" title="Sort" [(ngModel)]="pd(p).sort" [name]="'so' + p.id" />
                    <textarea class="field col-span-2 !py-1.5 text-sm" rows="2" placeholder="Caption (EN)" aria-label="Caption (EN)" [(ngModel)]="pd(p).caption" [name]="'ca' + p.id"></textarea>
                    <textarea class="field col-span-2 !py-1.5 text-sm" rows="2" placeholder="Caption (DE)" aria-label="Caption (DE)" [(ngModel)]="pd(p).caption_de" [name]="'cad' + p.id"></textarea>
                  </div>
                  <div class="mt-2 flex items-center gap-2">
                    <button class="btn !py-1" (click)="savePhoto(p)"><app-icon name="check" [size]="14" /> Save</button>
                    <a [href]="fullUrl(p)" target="_blank" class="btn-ghost !py-1 text-xs">Open</a>
                    <button class="icon-btn ml-auto hover:!text-red-500" (click)="removeItem(p)" aria-label="Delete photo"><app-icon name="trash" [size]="15" /></button>
                  </div>
                </li>
              } @empty {
                <li class="text-sm text-ink-mute">No photos yet. Add a few from travels or things you love doing.</li>
              }
            </ul>
          </section>

          <section class="card p-5">
            <div class="mb-4 flex flex-wrap items-center gap-2">
              <h2 class="mr-auto font-bold text-ink">Sections</h2>
              @for (k of kinds; track k) {
                <button class="chip" [class.!bg-accent]="kind() === k" [class.!text-bg]="kind() === k" (click)="kind.set(k)">{{ k }}</button>
              }
            </div>
            <p class="mb-4 text-xs text-ink-mute">Each entry is JSON. Fields ending in <code>_de</code> are the German version. Order with the sort number.</p>
            <ul class="space-y-3">
              @for (it of kindItems(); track it.id) {
                <li class="rounded-xl border border-line p-3">
                  <div class="mb-2 flex items-center gap-2">
                    <input class="field !w-20 !py-1 text-xs" type="number" [(ngModel)]="draft(it).sort" [name]="'sort' + it.id" aria-label="Sort" />
                    <span class="truncate text-sm font-semibold text-ink">{{ it.data.name || it.data.role || it.data.title || it.data.group || it.data.text }}</span>
                    <button class="btn ml-auto !py-1" (click)="saveItem(it)">Save</button>
                    <button class="icon-btn hover:!text-red-500" (click)="removeItem(it)" aria-label="Delete"><app-icon name="trash" [size]="15" /></button>
                  </div>
                  <textarea class="field font-mono text-xs" rows="6" [(ngModel)]="draft(it).json" [name]="'json' + it.id" spellcheck="false"></textarea>
                </li>
              }
            </ul>
            <button class="btn-ghost mt-4" (click)="addItem()"><app-icon name="plus" [size]="15" /> Add {{ kind() }}</button>
          </section>
        }

        <!-- ============ users ============ -->
        @case ('users') {
          <div class="overflow-x-auto rounded-xl border border-line bg-surface">
            <table class="w-full text-left text-sm">
              <thead class="text-xs uppercase tracking-wider text-ink-mute">
                <tr>
                  <th class="px-4 py-3">Name</th>
                  <th class="px-4 py-3">Email</th>
                  <th class="px-4 py-3">Joined</th>
                  <th class="px-4 py-3">Last seen</th>
                  <th class="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-line">
                @for (u of users(); track u.id) {
                  <tr>
                    <td class="px-4 py-3 font-medium text-ink">{{ u.name }} @if (u.role === 'admin') {<span class="chip ml-1">admin</span>}</td>
                    <td class="px-4 py-3">{{ u.email }}</td>
                    <td class="px-4 py-3">{{ i18n.date(u.createdAt) }}</td>
                    <td class="px-4 py-3">{{ u.lastSeen ? i18n.ago(u.lastSeen) : '—' }}</td>
                    <td class="px-4 py-3 text-right">
                      @if (u.role !== 'admin') {
                        <button class="icon-btn hover:!text-red-500" (click)="removeUser(u)" aria-label="Delete user"><app-icon name="trash" [size]="15" /></button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </main>
  `,
})
export class Admin implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  private router = inject(Router);
  session = inject(Session);
  site = inject(Site);
  i18n = inject(I18n);

  tab = signal<Tab>('overview');
  tabs: { id: Tab; label: string; icon: string; badge?: () => number }[] = [
    { id: 'overview', label: 'Overview', icon: 'chart' },
    { id: 'notes', label: 'Notes', icon: 'lock' },
    { id: 'posts', label: 'Posts', icon: 'pen' },
    { id: 'comments', label: 'Comments', icon: 'message', badge: () => this.session.badges().pending ?? 0 },
    { id: 'inbox', label: 'Messages', icon: 'inbox', badge: () => this.session.badges().messages ?? 0 },
    { id: 'contacts', label: 'Contact form', icon: 'mail', badge: () => this.session.badges().contacts ?? 0 },
    { id: 'content', label: 'Site content', icon: 'layers' },
    { id: 'users', label: 'Users', icon: 'users' },
  ];
  statCards: { key: keyof Stats; label: string; tab?: Tab }[] = [
    { key: 'online', label: 'Online now' },
    { key: 'users', label: 'Users', tab: 'users' },
    { key: 'notes', label: 'Private notes', tab: 'notes' },
    { key: 'posts', label: 'Posts', tab: 'posts' },
    { key: 'postViews', label: 'Post views', tab: 'posts' },
    { key: 'comments', label: 'Comments', tab: 'comments' },
    { key: 'pending', label: 'Awaiting review', tab: 'comments' },
    { key: 'unreadMessages', label: 'Unread messages', tab: 'inbox' },
    { key: 'openContacts', label: 'Open contact requests', tab: 'contacts' },
  ];

  stats = signal<Stats | null>(null);
  notes = signal<Note[]>([]);
  activeNote = signal<Partial<Note> | null>(null);
  noteView = signal<NoteView>('read');
  noteQuery = signal('');
  noteTagFilter = signal<string | null>(null);
  noteTagsText = '';
  savingNote = signal(false);
  noteAllTags = computed(() => {
    const s = new Set<string>();
    for (const n of this.notes()) for (const t of n.tags) s.add(t);
    return [...s].sort();
  });
  filteredNotes = computed(() => {
    const q = this.noteQuery().trim().toLowerCase();
    const tf = this.noteTagFilter();
    return this.notes().filter((n) => {
      if (tf && !n.tags.includes(tf)) return false;
      if (!q) return true;
      return n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q));
    });
  });
  posts = signal<Post[]>([]);
  editing = signal<Partial<Post> | null>(null);
  bodyLang = signal<'en' | 'de'>('en');
  tagText = '';
  comments = signal<Comment[]>([]);
  onlyPending = signal(true);
  conversations = signal<Conversation[]>([]);
  convUser = signal<{ id: string; name: string; email: string } | null>(null);
  convMessages = signal<Message[]>([]);
  replyText = '';
  contacts = signal<ContactMsg[]>([]);
  users = signal<AdminUser[]>([]);
  settingFields = SETTING_FIELDS;
  settings: Record<string, string> = {};
  kinds = Object.keys(KIND_TEMPLATES);
  kind = signal('experience');
  kindItems = computed(() => this.site.items(this.kind()));
  drafts: Record<string, { json: string; sort: number }> = {};
  photos = computed(() => this.site.items<Photo>('photo'));
  photoDrafts: Record<string, { place: string; place_de: string; date: string; caption: string; caption_de: string; sort: number }> = {};
  uploading = signal('');
  fullEdge = FULL_EDGE;

  ngOnInit() {
    const t = (location.hash.slice(1) || 'overview') as Tab;
    this.open(this.tabs.some((x) => x.id === t) ? t : 'overview');
  }

  open(t: Tab) {
    if (t === 'content') this.syncContentForm();
    this.tab.set(t);
    history.replaceState(null, '', '/admin#' + t);
    const load: Record<Tab, () => unknown> = {
      overview: () => this.api.stats().then((s) => this.stats.set(s)),
      notes: () => this.loadNotes(),
      posts: () => this.api.adminPosts().then((r) => this.posts.set(r.posts)),
      comments: () => this.loadComments(),
      inbox: () => this.api.inbox().then((r) => this.conversations.set(r.conversations)),
      contacts: () => this.api.contacts().then((r) => this.contacts.set(r.contacts)),
      content: () => this.loadContent(),
      users: () => this.api.users().then((r) => this.users.set(r.users)),
    };
    Promise.resolve(load[t]()).catch((e) => this.toast.error(e));
  }

  // personal notes (admin-only)
  async loadNotes() {
    const r = await this.api.adminNotes();
    this.notes.set(r.notes);
    const cur = this.activeNote();
    if (!cur && r.notes.length) {
      this.selectNote(r.notes[0]);
    } else if (cur?.id) {
      const fresh = r.notes.find((x) => x.id === cur.id);
      if (fresh) this.selectNote(fresh, this.noteView());
    }
  }
  selectNote(n: Note, view: NoteView = 'read') {
    this.noteTagsText = n.tags.join(', ');
    this.activeNote.set({ ...n });
    this.noteView.set(view);
  }
  newNote() {
    this.noteTagsText = '';
    this.activeNote.set({ title: '', body: '', tags: [], pinned: false });
    this.noteView.set('edit');
  }
  noteTagList(): string[] {
    return this.noteTagsText.split(',').map((t) => t.trim()).filter(Boolean);
  }
  noteSnippet(body: string): string {
    return (body || '').replace(/[#>*`_\[\]\-|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Empty note';
  }
  private upsertNoteInList(saved: Note) {
    this.notes.update((list) => {
      const rest = list.filter((x) => x.id !== saved.id);
      return [...rest, saved].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    });
  }
  async saveNote() {
    const n = this.activeNote();
    if (!n) return;
    const title = (n.title ?? '').trim();
    if (!title) {
      this.toast.raw('error', 'Title is required');
      return;
    }
    this.savingNote.set(true);
    try {
      const payload = { title, body: n.body ?? '', tags: this.noteTagList(), pinned: !!n.pinned };
      const r = n.id ? await this.api.updateNote(n.id, payload) : await this.api.createNote(payload);
      this.noteTagsText = r.note.tags.join(', ');
      this.activeNote.set({ ...r.note });
      this.upsertNoteInList(r.note);
      this.toast.raw('success', 'Private note saved');
    } catch (e) {
      this.toast.error(e);
    } finally {
      this.savingNote.set(false);
    }
  }
  async togglePinNote(n: Partial<Note>) {
    const prevPinned = !!n.pinned;
    n.pinned = !prevPinned;
    if (!n.id) {
      this.activeNote.set({ ...n });
      return;
    }
    this.activeNote.set({ ...n });
    this.notes.update((list) =>
      list
        .map((x) => (x.id === n.id ? { ...x, pinned: !!n.pinned } : x))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
    );
    try {
      const r = await this.api.updateNote(n.id, {
        title: n.title ?? 'Untitled',
        body: n.body ?? '',
        tags: this.noteTagList(),
        pinned: !!n.pinned,
      });
      this.activeNote.set({ ...r.note });
      this.upsertNoteInList(r.note);
      this.toast.raw('success', r.note.pinned ? 'Pinned note' : 'Unpinned note');
    } catch (e) {
      n.pinned = prevPinned;
      this.activeNote.set({ ...n });
      this.notes.update((list) =>
        list
          .map((x) => (x.id === n.id ? { ...x, pinned: prevPinned } : x))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
      );
      this.toast.error(e);
    }
  }
  async removeNote(n: Partial<Note>) {
    if (!n.id || !confirm(`Delete private note “${n.title}”?`)) return;
    const prevNotes = this.notes();
    const prevActive = this.activeNote();
    const prevTags = this.noteTagsText;
    const prevView = this.noteView();
    const next = prevNotes.filter((x) => x.id !== n.id);
    this.notes.set(next);
    this.activeNote.set(next[0] ? { ...next[0] } : null);
    this.noteTagsText = next[0] ? next[0].tags.join(', ') : '';
    this.noteView.set('read');
    try {
      await this.api.deleteNote(n.id);
      this.toast.raw('success', 'Note deleted');
    } catch (e) {
      this.notes.set(prevNotes);
      this.activeNote.set(prevActive);
      this.noteTagsText = prevTags;
      this.noteView.set(prevView);
      this.toast.error(e);
    }
  }
  async importNoteFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const body = await f.text();
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    const fallbackTitle = f.name.replace(/\.(md|markdown|txt)$/i, '');
    this.noteTagsText = 'imported';
    this.activeNote.set({ title: (heading || fallbackTitle).slice(0, 200), body: body.slice(0, 200_000), tags: ['imported'], pinned: false });
    this.noteView.set('split');
    this.toast.raw('info', 'Loaded file into editor. Click Save to store privately.');
  }
  async copyNoteMarkdown(n: Partial<Note>) {
    try {
      await navigator.clipboard.writeText(n.body ?? '');
      this.toast.raw('success', 'Markdown copied');
    } catch {
      this.toast.raw('error', 'Could not access clipboard');
    }
  }
  downloadNoteMarkdown(n: Partial<Note>) {
    const slug = (n.title || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'note';
    const blob = new Blob([n.body ?? ''], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // posts
  newPost() {
    this.tagText = '';
    this.editing.set({ title: '', slug: '', status: 'draft', body: '', body_de: '', summary: '', summary_de: '', title_de: '' });
  }
  edit(p: Post) {
    this.tagText = p.tags.join(', ');
    this.editing.set({ ...p });
  }
  autoSlug(p: Partial<Post>) {
    if (p.id) return;
    p.slug = (p.title ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80);
  }
  async savePost() {
    const p = this.editing()!;
    const payload = { ...p, tags: this.tagText.split(',').map((t) => t.trim()).filter(Boolean) } as any;
    try {
      const r = p.id ? await this.api.updatePost(p.id, payload) : await this.api.createPost(payload);
      this.editing.set(r.post);
      this.posts.update((ps) => {
        const rest = ps.filter((x) => x.id !== r.post.id);
        return [r.post, ...rest].sort((a, b) => (b.publishedAt ?? b.updatedAt) - (a.publishedAt ?? a.updatedAt));
      });
      this.site.invalidatePosts();
      this.toast.raw('success', 'Post saved');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async removePost(p: Post) {
    if (!confirm(`Delete “${p.title}” and its comments?`)) return;
    const prev = this.posts();
    this.posts.set(prev.filter((x) => x.id !== p.id));
    try {
      await this.api.deletePost(p.id);
      this.site.invalidatePosts();
      this.toast.raw('success', 'Post deleted');
    } catch (e) {
      this.posts.set(prev);
      this.toast.error(e);
    }
  }

  // comments
  loadComments() {
    return this.api.adminComments(this.onlyPending() ? 'pending' : undefined).then((r) => this.comments.set(r.comments));
  }
  async approve(c: Comment) {
    const prev = this.comments();
    const prevBadges = this.session.badges();
    this.comments.set(
      this.onlyPending()
        ? prev.filter((x) => x.id !== c.id)
        : prev.map((x) => (x.id === c.id ? { ...x, status: 'approved' as const } : x)),
    );
    if (c.status === 'pending') {
      this.session.badges.update((b) => ({ ...b, pending: Math.max(0, (b.pending ?? 1) - 1) }));
    }
    try {
      await this.api.approveComment(c.id);
      this.site.invalidatePosts();
      this.toast.raw('success', 'Approved');
    } catch (e) {
      this.comments.set(prev);
      this.session.badges.set(prevBadges);
      this.toast.error(e);
    }
  }
  async removeComment(c: Comment) {
    if (!confirm('Delete this comment?')) return;
    const prev = this.comments();
    const prevBadges = this.session.badges();
    const removedPending = prev.filter((x) => (x.id === c.id || x.parentId === c.id) && x.status === 'pending').length;
    this.comments.set(prev.filter((x) => x.id !== c.id && x.parentId !== c.id));
    if (removedPending > 0) {
      this.session.badges.update((b) => ({ ...b, pending: Math.max(0, (b.pending ?? removedPending) - removedPending) }));
    }
    try {
      await this.api.deleteComment(c.id);
      this.site.invalidatePosts();
      this.toast.raw('success', 'Comment deleted');
    } catch (e) {
      this.comments.set(prev);
      this.session.badges.set(prevBadges);
      this.toast.error(e);
    }
  }

  // inbox
  async openConv(userId: string) {
    try {
      const r = await this.api.conversation(userId);
      this.convUser.set(r.user);
      this.convMessages.set(r.messages);
      const unreadInConv = this.conversations().find((c) => c.userId === userId)?.unread ?? 0;
      if (unreadInConv > 0) {
        this.conversations.update((cs) => cs.map((c) => (c.userId === userId ? { ...c, unread: 0 } : c)));
        this.session.badges.update((b) => ({ ...b, messages: Math.max(0, (b.messages ?? unreadInConv) - unreadInConv) }));
      }
    } catch (e) {
      this.toast.error(e);
    }
  }
  async sendReply() {
    const u = this.convUser();
    if (!u || !this.replyText.trim()) return;
    try {
      const r = await this.api.reply(u.id, this.replyText.trim());
      this.convMessages.update((m) => [...m, r.message]);
      this.replyText = '';
    } catch (e) {
      this.toast.error(e);
    }
  }

  // contacts
  async toggleHandled(c: ContactMsg) {
    const prev = this.contacts();
    const prevBadges = this.session.badges();
    const nextHandled = !c.handled;
    this.contacts.set(prev.map((x) => (x.id === c.id ? { ...x, handled: nextHandled } : x)));
    this.session.badges.update((b) => ({ ...b, contacts: Math.max(0, (b.contacts ?? 0) + (nextHandled ? -1 : 1)) }));
    try {
      await this.api.markContact(c.id, nextHandled);
    } catch (e) {
      this.contacts.set(prev);
      this.session.badges.set(prevBadges);
      this.toast.error(e);
    }
  }
  async removeContact(c: ContactMsg) {
    if (!confirm('Delete this message?')) return;
    const prev = this.contacts();
    const prevBadges = this.session.badges();
    this.contacts.set(prev.filter((x) => x.id !== c.id));
    if (!c.handled) this.session.badges.update((b) => ({ ...b, contacts: Math.max(0, (b.contacts ?? 1) - 1) }));
    try {
      await this.api.deleteContact(c.id);
      this.toast.raw('success', 'Message deleted');
    } catch (e) {
      this.contacts.set(prev);
      this.session.badges.set(prevBadges);
      this.toast.error(e);
    }
  }

  // site content
  draft(it: Item) {
    return (this.drafts[it.id] ??= { json: JSON.stringify(it.data, null, 2), sort: it.sort });
  }
  private syncContentForm() {
    this.settings = { ...this.site.s() };
    const next: Record<string, { json: string; sort: number }> = {};
    for (const it of this.site.content()?.items ?? []) {
      next[it.id] = { json: JSON.stringify(it.data, null, 2), sort: it.sort };
    }
    this.drafts = next;
    this.photoDrafts = {};
  }
  async loadContent() {
    await this.site.load(true);
    this.syncContentForm();
  }
  async saveSettings() {
    const out: Record<string, string> = {};
    for (const f of SETTING_FIELDS) out[f.key] = this.settings[f.key] ?? '';
    const prev = this.site.content();
    this.site.patchSettings(out);
    try {
      await this.api.saveSettings(out);
      this.toast.raw('success', 'Settings saved');
    } catch (e) {
      this.site.replace(prev);
      this.toast.error(e);
    }
  }
  async saveItem(it: Item) {
    let data: unknown;
    try {
      data = JSON.parse(this.drafts[it.id].json);
    } catch {
      this.toast.raw('error', 'Invalid JSON');
      return;
    }
    const parsedSort = Number(this.drafts[it.id].sort);
    const sort = Number.isFinite(parsedSort) ? parsedSort : it.sort;
    const prev = this.site.content();
    const prevDraft = { ...this.drafts[it.id] };
    this.site.upsertItem({ ...it, data, sort });
    this.drafts[it.id] = { json: JSON.stringify(data, null, 2), sort };
    try {
      await this.api.saveItem(it.id, data, sort);
      this.toast.raw('success', 'Saved');
    } catch (e) {
      this.site.replace(prev);
      this.drafts[it.id] = prevDraft;
      this.toast.error(e);
    }
  }
  async addItem() {
    try {
      const r = await this.api.addItem(this.kind(), KIND_TEMPLATES[this.kind()]);
      this.drafts[r.item.id] = { json: JSON.stringify(r.item.data, null, 2), sort: r.item.sort };
      this.site.upsertItem(r.item);
      this.toast.raw('info', 'Added an empty entry at the end. Fill it in and save.');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async removeItem(it: Item) {
    if (!confirm('Delete this entry?')) return;
    const prev = this.site.content();
    const prevDraft = this.drafts[it.id];
    delete this.drafts[it.id];
    this.site.removeItem(it.id);
    try {
      await this.api.deleteItem(it.id);
      this.toast.raw('success', 'Entry deleted');
    } catch (e) {
      if (prevDraft) this.drafts[it.id] = prevDraft;
      this.site.replace(prev);
      this.toast.error(e);
    }
  }

  // gallery photos
  thumbUrl = (p: Item<Photo>) => photoUrl(p.id, p.data, true);
  fullUrl = (p: Item<Photo>) => photoUrl(p.id, p.data);
  pd(p: Item<Photo>) {
    const d = p.data;
    return (this.photoDrafts[p.id] ??= {
      place: d.place ?? '', place_de: d.place_de ?? '', date: d.date ?? '',
      caption: d.caption ?? '', caption_de: d.caption_de ?? '', sort: p.sort,
    });
  }
  async addPhotos(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    let done = 0;
    for (const [n, file] of files.entries()) {
      this.uploading.set(`Uploading ${n + 1} / ${files.length}…`);
      let id: string | null = null;
      try {
        const full = await shrinkImage(file, FULL_EDGE, 0.84, 1_450_000);
        const thumb = await shrinkImage(file, THUMB_EDGE, 0.8, 380_000);
        const data: Photo = {
          place: '', place_de: '', caption: '', caption_de: '',
          date: new Date(file.lastModified || Date.now()).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
          w: full.w, h: full.h, v: Date.now(),
        };
        const r = await this.api.addItem('photo', data);
        id = r.item.id;
        await this.api.uploadPhoto(id, full.blob);
        await this.api.uploadPhoto(id, thumb.blob, true);
        this.site.upsertItem(r.item);
        done++;
      } catch (err) {
        if (id) await this.api.deleteItem(id).catch(() => {});
        this.toast.raw('error', `${file.name}: ${(err as any)?.error?.message ?? (err as Error)?.message ?? 'upload failed'}`);
      }
    }
    this.uploading.set('');
    if (done) this.toast.raw('success', done === 1 ? 'Photo added. Give it a place and caption.' : `${done} photos added. Give them a place and caption.`);
  }
  async savePhoto(p: Item<Photo>) {
    const d = this.pd(p);
    const parsedSort = Number(d.sort);
    const sort = Number.isFinite(parsedSort) ? parsedSort : p.sort;
    const data: Photo = { ...p.data, place: d.place.trim(), place_de: d.place_de.trim(), date: d.date.trim(), caption: d.caption.trim(), caption_de: d.caption_de.trim() };
    const prev = this.site.content();
    this.site.upsertItem({ ...p, data, sort });
    try {
      await this.api.saveItem(p.id, data, sort);
      this.toast.raw('success', 'Photo saved');
    } catch (e) {
      this.site.replace(prev);
      this.toast.error(e);
    }
  }

  // cv / live / users
  async uploadCv(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      await this.api.uploadCv(f);
      this.site.setHasCv(true);
      this.toast.raw('success', 'CV uploaded');
    } catch (err) {
      this.toast.error(err);
    }
  }
  async deleteCv() {
    if (!confirm('Remove the CV?')) return;
    const prev = this.site.content();
    this.site.setHasCv(false);
    try {
      await this.api.deleteCv();
      this.toast.raw('success', 'CV removed');
    } catch (e) {
      this.site.replace(prev);
      this.toast.error(e);
    }
  }
  async clearChat() {
    if (!confirm('Clear the whole live chat history?')) return;
    try {
      await this.api.clearChat();
      this.toast.raw('success', 'Chat cleared');
    } catch (e) {
      this.toast.error(e);
    }
  }
  async removeUser(u: AdminUser) {
    if (!confirm(`Delete ${u.name} (${u.email}) with all comments and messages?`)) return;
    const prev = this.users();
    this.users.set(prev.filter((x) => x.id !== u.id));
    try {
      await this.api.deleteUser(u.id);
      this.toast.raw('success', 'User deleted');
    } catch (e) {
      this.users.set(prev);
      this.toast.error(e);
    }
  }
  async logout() {
    await this.api.logout().catch(() => {});
    this.session.set(null);
    this.router.navigateByUrl('/');
  }
}
