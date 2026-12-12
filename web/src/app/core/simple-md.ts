import { Directive, ElementRef, HostListener, Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function inlineMd(raw: string): string {
  const codeSlots: string[] = [];
  let s = raw.replace(/`([^`]+)`/g, (_m, c: string) => {
    const idx = codeSlots.push(`<code>${esc(c)}</code>`) - 1;
    return `\u0000${idx}\u0000`;
  });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const cleanUrl = url.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|mailto:|\/(?!\/))/.test(cleanUrl)) return label;
    const ext = /^https?:\/\//.test(cleanUrl) && !cleanUrl.startsWith(location.origin);
    return `<a href="${esc(cleanUrl)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codeSlots[Number(i)]);
}

/** Lightweight, XSS-safe subset Markdown renderer for short CMS copy (avoids loading marked + DOMPurify on /). */
export function renderSimpleMarkdown(src: string | null | undefined): string {
  const text = (src ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';
  const blocks = text.split(/\n{2,}/);
  return blocks
    .map((block) => {
      const lines = block.split('\n');
      if (lines.every((l) => /^[-*]\s+/.test(l.trim()))) {
        return `<ul>${lines.map((l) => `<li>${inlineMd(l.trim().replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`;
      }
      const h = /^(#{1,3})\s+(.+)$/.exec(block.trim());
      if (h) return `<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`;
      return `<p>${lines.map((l) => inlineMd(l)).join('<br>')}</p>`;
    })
    .join('');
}

@Pipe({ name: 'simpleMd' })
export class SimpleMdPipe implements PipeTransform {
  private s = inject(DomSanitizer);
  transform(src: string | null | undefined): SafeHtml {
    return this.s.bypassSecurityTrustHtml(renderSimpleMarkdown(src));
  }
}

/** Internal links inside rendered markdown navigate with the router instead of reloading the page. */
@Directive({ selector: '[routerLinks]' })
export class RouterLinks {
  private router = inject(Router);
  private el = inject(ElementRef<HTMLElement>);
  @HostListener('click', ['$event'])
  onClick(e: MouseEvent) {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || !this.el.nativeElement.contains(a) || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/')) {
      e.preventDefault();
      this.router.navigateByUrl(href);
    }
  }
}
