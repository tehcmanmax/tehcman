import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
export { RouterLinks } from './simple-md';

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

export function readingMinutes(text: string): number {
  return Math.max(1, Math.round((text ?? '').split(/\s+/).length / 220));
}
