import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg width="43" height="34" viewBox="0 0 48 36" fill="currentColor" aria-hidden="true">
      <circle cx="36" cy="7" r="5.3" fill="var(--sun)" />
      <path d="M0 32 17.5 2l8.7 15-4.5 7.6L17.5 17 9 32zm20 0 12.8-21.8L46 32h-9l-4.2-7-4 7z" />
    </svg>
  `,
})
export class Logo {}
