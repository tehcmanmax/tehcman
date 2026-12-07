import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Toast, ToastItem } from '../core/stores';
import { Icon } from './icon';

/**
 * Aura-styled toast stack (success / info / warn / error) with auto-dismiss and pause on hover.
 * Replaces PrimeNG Toast without the PrimeUI v22 license watermark covering the bottom-right corner.
 */
@Component({
  selector: 'app-toast',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="pointer-events-none fixed right-4 top-16 z-[110] flex w-[min(23rem,calc(100vw-2rem))] flex-col gap-2.5 sm:right-6"
      aria-live="polite"
      aria-atomic="false"
    >
      @for (m of toast.items(); track m.id) {
        <div
          class="toast-in pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur-md"
          [class]="tone(m)"
          [attr.role]="m.severity === 'error' ? 'alert' : 'status'"
          (mouseenter)="toast.pause(m.id)"
          (mouseleave)="toast.resume(m.id)"
        >
          <app-icon [name]="icon(m.severity)" [size]="17" class="mt-0.5 shrink-0" />
          <div class="min-w-0 flex-1">
            <p class="font-medium leading-snug">{{ m.summary }}</p>
            @if (m.detail) {
              <p class="mt-0.5 text-xs opacity-80">{{ m.detail }}</p>
            }
          </div>
          <button
            type="button"
            class="-mr-1 -mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-70 transition hover:bg-white/10 hover:opacity-100"
            (click)="toast.dismiss(m.id)"
            aria-label="Close"
          >
            <app-icon name="x" [size]="14" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-in {
      animation: toast-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    @keyframes toast-in {
      from {
        opacity: 0;
        transform: translateY(-8px) scale(0.97);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }
  `,
})
export class ToastHost {
  toast = inject(Toast);

  tone(m: ToastItem): string {
    switch (m.severity) {
      case 'success':
        return 'border-emerald-500/35 bg-emerald-50/95 text-emerald-900 dark:bg-emerald-950/85 dark:text-emerald-200';
      case 'warn':
        return 'border-amber-500/35 bg-amber-50/95 text-amber-900 dark:bg-amber-950/85 dark:text-amber-200';
      case 'error':
        return 'border-red-500/40 bg-red-50/95 text-red-900 dark:bg-red-950/85 dark:text-red-200';
      default:
        return 'border-teal-500/35 bg-white/95 text-slate-900 dark:bg-[#0e1f2d]/90 dark:text-teal-200';
    }
  }

  icon(s: ToastItem['severity']): string {
    switch (s) {
      case 'success':
        return 'check';
      case 'error':
        return 'x';
      default:
        return 'message';
    }
  }
}
