import { vi } from 'vitest';

export class FakeWorker {
  static install() {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  }
  static instances: FakeWorker[] = [];
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeWorker.instances.push(this); }
  receive(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
}
