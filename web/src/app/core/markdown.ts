import { Directive, ElementRef, HostListener, Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

// External links open in a new tab, safely.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (/^https?:\/\//.test(href) && !href.startsWith(location.origin)) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  }
});

export function renderMarkdown(src: string | null | undefined): string {
  return DOMPurify.sanitize(marked.parse(src ?? '', { async: false }) as string);
}

/** Markdown → sanitized HTML (marked + DOMPurify). */
@Pipe({ name: 'md' })
export class MdPipe implements PipeTransform {
  private s = inject(DomSanitizer);
  transform(src: string | null | undefined): SafeHtml {
    // Already sanitized by DOMPurify; tell Angular not to strip it again.
    return this.s.bypassSecurityTrustHtml(renderMarkdown(src));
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

export function readingMinutes(text: string): number {
  return Math.max(1, Math.round((text ?? '').split(/\s+/).length / 220));
}
