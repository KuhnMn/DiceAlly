import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CharacterSharingService } from './character-sharing.service';
import { SharedCharacterBannerComponent } from './shared-character-banner.component';

describe('Shared character banner', () => {
  it('announces a newer synced revision and leaves reloading to the user', async () => {
    const character = { ownerUid: 'owner', characterId: 'hero' };
    const syncCompleted = signal(0);
    const sharedRevision = vi.fn().mockResolvedValue(1);
    TestBed.configureTestingModule({ providers: [{
      provide: CharacterSharingService, useValue: { syncCompleted, changed: signal(0), sharedRevision },
    }] });
    const fixture = TestBed.createComponent(SharedCharacterBannerComponent);
    fixture.componentRef.setInput('character', character);
    fixture.componentRef.setInput('loadedVersion', 1);
    fixture.componentRef.setInput('viewOnly', true);
    const refresh = vi.fn();
    fixture.componentInstance.refresh.subscribe(refresh);
    await fixture.whenStable();
    const banner: HTMLElement = fixture.nativeElement;
    expect(banner.textContent).toContain('View Only');
    expect(banner.textContent).not.toContain('Updated Version Available');

    sharedRevision.mockResolvedValue(2);
    syncCompleted.update(count => count + 1);
    await fixture.whenStable();
    expect(sharedRevision).toHaveBeenLastCalledWith(character);
    expect(banner.querySelector('[role="status"]')?.textContent).toContain('Updated Version Available');
    expect(refresh).not.toHaveBeenCalled();
    banner.querySelector('button')?.click();
    expect(refresh).toHaveBeenCalledOnce();

    fixture.componentRef.setInput('loadedVersion', 2);
    await fixture.whenStable();
    expect(banner.textContent).not.toContain('Updated Version Available');
  });
});
