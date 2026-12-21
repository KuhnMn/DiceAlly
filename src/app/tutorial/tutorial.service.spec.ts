import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';
import { CharacterLibraryService } from '../characters/character-library.service';
import { validateBasicInfo } from '../editor/basic-info';
import { tutorialSteps } from './tutorial-content';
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

  it('resumes a previous beta draft at the same lesson and adds the practice feat', () => {
    sessionStorage.setItem('diceally.tutorial.v2', JSON.stringify({
      step: 8,
      sheet: { character: { characterUuid: 'practice', name: 'Existing Rowan' }, features: [{ name: 'Keep my feature' }] },
    }));
    TestBed.configureTestingModule({ providers: [
      { provide: CharacterLibraryService, useValue: {} },
      { provide: Router, useValue: {} },
    ] });
    const practice = TestBed.inject(TutorialService);
    expect(tutorialSteps[practice.step()].id).toBe('rest');
    expect(practice.practiceSheet().character?.name).toBe('Existing Rowan');
    expect(practice.practiceSheet().features?.map(feature => feature.name)).toEqual(['Keep my feature', 'Trail Training']);
  });

});
