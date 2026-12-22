import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('displays the newest release as plain text and loads license texts on demand', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: () => [{ version: '1.2.3', changes: ['<b>Update</b>'] }] })
      .mockResolvedValueOnce({ ok: true, text: () => 'License notice' });
    vi.stubGlobal('fetch', request);
    const fixture = TestBed.createComponent(AboutComponent);
    fixture.componentRef.setInput('initial', 'changelog');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.releases()).toHaveLength(1));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('details[open] li').textContent).toBe('<b>Update</b>');
    expect(request).toHaveBeenCalledTimes(1);
    fixture.componentInstance.section.set('licenses');
    fixture.detectChanges();
    const details = fixture.nativeElement.querySelector('details');
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(fixture.componentInstance.notices()).toBe('License notice'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('pre').textContent).toBe('License notice');
  });

  it('keeps the release archive link available when local notes fail to load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const fixture = TestBed.createComponent(AboutComponent);
    fixture.componentRef.setInput('initial', 'changelog');
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.releases()).toEqual([]));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('could not be loaded');
    expect(fixture.nativeElement.querySelector('a').href).toBe('https://github.com/KuhnMn/DiceAlly/releases');
  });
});
