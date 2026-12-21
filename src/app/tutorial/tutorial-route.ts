import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { CharacterSessionService } from '../characters/character-session.service';
import { TutorialService } from './tutorial.service';
import { markTutorialOpened } from './tutorial-visit';

export const openTutorialSheet: CanActivateFn = () => {
  const tutorial = inject(TutorialService);
  inject(CharacterSessionService).openPractice(tutorial.practiceSheet(), sheet => tutorial.save(sheet));
  markTutorialOpened();
  return true;
};
