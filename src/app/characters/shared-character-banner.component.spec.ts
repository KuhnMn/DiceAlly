import { AppDialogService } from '../services/app-dialog.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CharacterSharingService } from './character-sharing.service';
import { SharedCharacterBannerComponent } from './shared-character-banner.component';

describe('Shared character banner', () => {
  it('announces a newer synced revision and leaves reloading to the user', async () => {
    const character = { ownerUid: 'owner', characterId: 'hero' };
    const syncCompleted = signal(0);
    const sharedStatus = vi.fn().mockResolvedValue({ role: 'view', version: 1 });
    TestBed.configureTestingModule({ providers: [{
      provide: CharacterSharingService, useValue: { syncCompleted, changed: signal(0), sharedStatus },
    }] });
    const fixture = TestBed.createComponent(SharedCharacterBannerComponent);
    fixture.componentRef.setInput('character', character);
    fixture.componentRef.setInput('loadedVersion', 1);
    fixture.componentRef.setInput('viewOnly', true);
    const refresh = vi.fn();
    fixture.componentInstance.refresh.subscribe(refresh);
    const accessChanged = vi.fn();
    fixture.componentInstance.accessChanged.subscribe(accessChanged);
    await fixture.whenStable();
    const banner: HTMLElement = fixture.nativeElement;
    expect(banner.textContent).toContain('View Only');
    expect(banner.textContent).not.toContain('New version available');

    expect(banner.textContent).not.toContain('Reload');
    banner.querySelector('button')?.click();
    await fixture.whenStable();
    const dialogs = TestBed.inject(AppDialogService);
    expect(dialogs.current()).toMatchObject({ title: 'View Only', secondaryLabel: 'Reload', confirmLabel: 'Close' });
    expect(banner.textContent).not.toContain('Reload');
    dialogs.finish(true);
    await fixture.whenStable();
    fixture.componentRef.setInput('viewOnly', false);
    sharedStatus.mockResolvedValue({ role: 'edit', version: 2 });
    syncCompleted.update(count => count + 1);
    await fixture.whenStable();
    expect(sharedStatus).toHaveBeenLastCalledWith(character);
    expect(accessChanged).toHaveBeenLastCalledWith('edit');
    expect(banner.querySelector('[role="status"]')?.textContent).toContain('New version available');
    expect(refresh).not.toHaveBeenCalled();
    banner.querySelector('app-character-notice button')?.dispatchEvent(new MouseEvent('click'));
    expect(refresh).toHaveBeenCalledOnce();
    banner.querySelector('button')?.click();
    expect(dialogs.current()?.title).toBe('Shared · Can Edit');
    dialogs.finish(false);
    await fixture.whenStable();
    expect(refresh).toHaveBeenCalledTimes(2);

    fixture.componentRef.setInput('loadedVersion', 2);
    await fixture.whenStable();
    expect(banner.textContent).not.toContain('New version available');

    sharedStatus.mockRejectedValueOnce(new Error('Offline'));
    syncCompleted.update(count => count + 1);
    await fixture.whenStable();
    expect(accessChanged).toHaveBeenLastCalledWith('edit');

    fixture.componentRef.setInput('editAccessRemoved', true);
    await fixture.whenStable();
    expect(banner.textContent).toContain('Open Sheet');
    expect(banner.textContent).not.toContain('Saved changes sync');
    fixture.componentRef.setInput('accessRevoked', true);
    await fixture.whenStable();
    expect(banner.textContent).toContain('Back to Characters');
    expect(banner.textContent).not.toContain('Open Sheet');
    sharedStatus.mockResolvedValue(null);
    syncCompleted.update(count => count + 1);
    await fixture.whenStable();
    expect(accessChanged).toHaveBeenLastCalledWith(null);
  });
});
