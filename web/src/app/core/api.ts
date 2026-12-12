import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type Role = 'user' | 'admin';
export interface User { id: string; email: string; name: string; role: Role }
export interface Badges { messages?: number; pending?: number; contacts?: number }
export interface Item<T = any> { id: string; kind: string; sort: number; data: T }
export interface Content { settings: Record<string, string>; items: Item[]; hasCv: boolean }
export interface PostSummary {
  id: string; slug: string; title: string; title_de: string | null; summary: string | null; summary_de: string | null;
  tags: string[]; status: 'draft' | 'published'; publishedAt: number | null; updatedAt: number; views: number; comments?: number;
}
export interface Post extends PostSummary { body: string; body_de: string | null }
export interface Note { id: string; title: string; body: string; tags: string[]; pinned: boolean; createdAt: number; updatedAt: number }
export interface Comment {
  id: string; thread: string; parentId: string | null; name: string; verified: boolean; isAdmin: boolean; isMine: boolean;
  body: string; status: 'approved' | 'pending'; createdAt: number;
}
export interface Message { id: string; fromAdmin: boolean; body: string; createdAt: number; readAt: number | null }
export interface Repo { name: string; description: string | null; url: string; stars: number; language: string | null; pushedAt: string }
export interface Conversation { userId: string; name: string; email: string; lastBody: string; lastAt: number; unread: number }
export interface ContactMsg { id: string; name: string; email: string; message: string; createdAt: number; handled: boolean }
export interface AdminUser { id: string; email: string; name: string; role: Role; createdAt: number; lastSeen: number | null }
export interface Stats { users: number; posts: number; comments: number; pending: number; unreadMessages: number; openContacts: number; postViews: number; notes: number; online: number }

type BootPrefetch = {
  content?: Promise<Content | null>;
  posts?: Promise<{ posts: PostSummary[] } | null>;
  github?: Promise<{ repos: Repo[]; fetchedAt?: string } | null>;
};

function takeBoot<K extends keyof BootPrefetch>(key: K): BootPrefetch[K] | undefined {
  const b = (window as unknown as { __boot?: BootPrefetch }).__boot;
  if (!b || !b[key]) return undefined;
  const p = b[key];
  delete b[key];
  return p;
}

/** Thin typed wrapper over the REST API (same contract as the Quarkus twin). */
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private get = <T>(p: string, headers?: Record<string, string>) => firstValueFrom(this.http.get<T>('/api' + p, headers ? { headers } : undefined));
  private post = <T>(p: string, b: unknown = {}) => firstValueFrom(this.http.post<T>('/api' + p, b));
  private put = <T>(p: string, b: unknown = {}) => firstValueFrom(this.http.put<T>('/api' + p, b));
  private del = <T>(p: string, b?: unknown) => firstValueFrom(this.http.delete<T>('/api' + p, { body: b }));

  // auth & account
  me = () => this.get<{ user: User | null; badges?: Badges }>('/auth/me');
  login = (email: string, password: string) => this.post<{ user: User }>('/auth/login', { email, password });
  register = (b: { name: string; email: string; password: string; setupCode?: string }) => this.post<{ user: User }>('/auth/register', b);
  logout = () => this.post('/auth/logout');
  rename = (name: string) => this.put<{ user: User }>('/account', { name });
  changePassword = (current: string, next: string) => this.put('/account/password', { current, next });
  deleteAccount = (password: string) => this.del('/account', { password });

  // public content
  content = async (fresh = false): Promise<Content> => {
    if (!fresh) {
      const pre = takeBoot('content');
      if (pre) {
        const hit = await pre.catch(() => null);
        if (hit) return hit;
      }
      return this.get<Content>('/content');
    }
    return this.get<Content>('/content?fresh=1&_=' + Date.now(), { 'Cache-Control': 'no-cache' });
  };
  github = async (): Promise<{ repos: Repo[]; fetchedAt?: string }> => {
    const pre = takeBoot('github');
    if (pre) {
      const hit = await pre.catch(() => null);
      if (hit) return hit;
    }
    return this.get<{ repos: Repo[]; fetchedAt?: string }>('/github');
  };
  posts = async (): Promise<{ posts: PostSummary[] }> => {
    const pre = takeBoot('posts');
    if (pre) {
      const hit = await pre.catch(() => null);
      if (hit) return hit;
    }
    return this.get<{ posts: PostSummary[] }>('/posts');
  };
  postBySlug = (slug: string) => this.get<{ post: Post }>('/posts/' + encodeURIComponent(slug));
  view = (slug: string) => this.post<{ views: number }>(`/posts/${encodeURIComponent(slug)}/view`);
  comments = (thread: string) => this.get<{ comments: Comment[] }>('/comments?thread=' + encodeURIComponent(thread));
  addComment = (b: { thread: string; body: string; parentId?: string | null; name?: string; website?: string }) =>
    this.post<{ comment: Comment | null; status: 'approved' | 'pending' }>('/comments', b);
  deleteComment = (id: string) => this.del('/comments/' + id);
  contact = (b: { name: string; email: string; message: string; website?: string }) => this.post('/contact', b);
  messages = () => this.get<{ messages: Message[] }>('/messages');
  sendMessage = (body: string) => this.post<{ message: Message }>('/messages', { body });

  // admin
  stats = () => this.get<Stats>('/admin/stats');
  adminPosts = () => this.get<{ posts: Post[] }>('/admin/posts');
  createPost = (p: Partial<Post>) => this.post<{ post: Post }>('/admin/posts', p);
  updatePost = (id: string, p: Partial<Post>) => this.put<{ post: Post }>('/admin/posts/' + id, p);
  deletePost = (id: string) => this.del('/admin/posts/' + id);
  adminNotes = () => this.get<{ notes: Note[] }>('/admin/notes');
  adminNote = (id: string) => this.get<{ note: Note }>('/admin/notes/' + id);
  createNote = (n: { title: string; body: string; tags: string[]; pinned: boolean }) => this.post<{ note: Note }>('/admin/notes', n);
  updateNote = (id: string, n: { title: string; body: string; tags: string[]; pinned: boolean }) => this.put<{ note: Note }>('/admin/notes/' + id, n);
  deleteNote = (id: string) => this.del('/admin/notes/' + id);
  adminComments = (status?: 'pending') => this.get<{ comments: Comment[] }>('/admin/comments' + (status ? '?status=pending' : ''));
  approveComment = (id: string) => this.post(`/admin/comments/${id}/approve`);
  inbox = () => this.get<{ conversations: Conversation[] }>('/admin/inbox');
  conversation = (userId: string) => this.get<{ user: { id: string; name: string; email: string }; messages: Message[] }>('/admin/inbox/' + userId);
  reply = (userId: string, body: string) => this.post<{ message: Message }>('/admin/inbox/' + userId, { body });
  contacts = () => this.get<{ contacts: ContactMsg[] }>('/admin/contacts');
  markContact = (id: string, handled: boolean) => this.put('/admin/contacts/' + id, { handled });
  deleteContact = (id: string) => this.del('/admin/contacts/' + id);
  users = () => this.get<{ users: AdminUser[] }>('/admin/users');
  deleteUser = (id: string) => this.del('/admin/users/' + id);
  saveSettings = (s: Record<string, string>) => this.put('/admin/settings', s);
  addItem = (kind: string, data: unknown) => this.post<{ item: Item }>('/admin/items', { kind, data });
  saveItem = (id: string, data: unknown, sort?: number) => this.put('/admin/items/' + id, { data, sort });
  deleteItem = (id: string) => this.del('/admin/items/' + id);
  uploadCv = (file: Blob) => firstValueFrom(this.http.put('/api/admin/cv', file, { headers: { 'Content-Type': 'application/pdf' } }));
  deleteCv = () => this.del('/admin/cv');
  uploadPhoto = (id: string, image: Blob, thumb = false) =>
    firstValueFrom(this.http.put(`/api/admin/photos/${encodeURIComponent(id)}${thumb ? '?s=t' : ''}`, image, { headers: { 'Content-Type': image.type || 'image/jpeg' } }));
  clearChat = () => this.post('/admin/live/clear');
  deleteChat = (id: string) => this.del('/admin/live/' + id);
}

/** Pulls the human-readable message out of an API error. */
export function errMsg(e: any, fallback = 'Something went wrong.'): string {
  return e?.error?.message ?? (e?.status === 0 ? 'Network error. Are you offline?' : fallback);
}
export function errCode(e: any): string | undefined {
  return e?.error?.error;
}
