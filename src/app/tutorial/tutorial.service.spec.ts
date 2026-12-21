import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';
import { CharacterLibraryService } from '../characters/character-library.service';
import { validateBasicInfo } from '../editor/basic-info';
import { TutorialService } from './tutorial.service';

describe('Tutorial practice', () => {
  afterEach(() => sessionStorage.clear());

  it('resumes its own draft and writes to the character library only on Keep a Copy', async () => {
    const duplicate = vi.fn().mockResolvedValue(undefined);
    const navigateByUrl = vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({ providers: [
      { provide: CharacterLibraryService, useValue: { duplicate } },
      { provide: Router, useValue: { url: '/tutorial/creator', navigateByUrl } },
    ] });
    const practice = TestBed.inject(TutorialService);
    const sheet = practice.practiceSheet();
    expect(() => validateBasicInfo(sheet)).not.toThrow();
    sheet.character!.name = 'Practice Draft';
    await practice.navigate(4);
    expect(navigateByUrl).toHaveBeenLastCalledWith('/tutorial/sheet');
    practice.save(sheet);
    sheet.character!.name = 'Unsaved name';
    expect(duplicate).not.toHaveBeenCalled();

    const resumed = TestBed.runInInjectionContext(() => new TutorialService());
    expect(resumed.step()).toBe(4);
    navigateByUrl.mockResolvedValueOnce(false);
    expect(await resumed.navigate(3)).toBe(false);
    expect(resumed.step()).toBe(4);
    expect(resumed.practiceSheet().character?.name).toBe('Practice Draft');
    await resumed.keepCopy();
    expect(duplicate).toHaveBeenCalledWith(expect.objectContaining({ character: expect.objectContaining({ name: 'Practice Draft' }) }), 'Practice Draft');
  });
});
