import { Injectable, signal } from '@angular/core';

import type { DawnPreview } from './dawn-recovery';

export interface AppDialogRequest {
  dawn?: DawnPreview;
  title: string;
  message: string;
  confirmLabel: string;
  cancellable: boolean;
  copyValue?: string;
  secondaryLabel?: string;
  resolve: (accepted: boolean) => void;
}

/** Queued dialogs let route guards await a decision without blocking the browser. */
@Injectable({ providedIn: 'root' })
export class AppDialogService {
  readonly current = signal<AppDialogRequest | null>(null);
  private readonly queue: AppDialogRequest[] = [];

  confirm(message: string, title = 'Confirm Change', confirmLabel = 'Continue', dawn?: DawnPreview): Promise<boolean> {
    return this.open({ title, message, confirmLabel, dawn, cancellable: true });
  }
  alert(message: string): Promise<boolean> {
    return this.open({ title: 'Notice', message, confirmLabel: 'OK', cancellable: false });
  }
  /** True acknowledges the notice; false selects the explicit secondary action. Dismissal acknowledges it. */
  alertWithAction(message: string, title: string, secondaryLabel: string, confirmLabel = 'Okay'): Promise<boolean> {
    return this.open({ title, message, confirmLabel, secondaryLabel, cancellable: false });
  }
  showCopy(message: string, value: string): Promise<boolean> {
    return this.open({ title: 'Copy Manually', message, copyValue: value, confirmLabel: 'Close', cancellable: false });
  }
  private open(options: Omit<AppDialogRequest, 'resolve'>): Promise<boolean> {
    return new Promise(resolve => {
      this.queue.push({ ...options, resolve });
      this.next();
    });
  }
  finish(accepted: boolean) {
    const request = this.current();
    this.current.set(null);
    request?.resolve(accepted);
    this.next();
  }
  private next() {
    if (!this.current()) this.current.set(this.queue.shift() ?? null);
  }
}
