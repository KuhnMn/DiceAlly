import { Component, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { ControlContainer, FormsModule, NgForm } from '@angular/forms';
import { AbilityScores } from '../models/character.model';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { UiIconComponent } from '../ui-icon.component';
import { DEFENSE_ABILITIES } from './basic-info';

@Component({
  selector: 'app-ability-score-grid',
  imports: [FormsModule, UiIconComponent],
  templateUrl: './ability-score-grid.component.html',
  styleUrls: ['./editor.css', './editor-steppers.css'],
  // Basic Info registers its controls with the creator form. The wizard edits a separate draft.
  changeDetection: ChangeDetectionStrategy.Eager,
  viewProviders: [{ provide: ControlContainer, useFactory: () => inject(NgForm, { optional: true }) }],
})
export class AbilityScoreGridComponent {
  readonly scores = input.required<AbilityScores>();
  readonly totals = input<AbilityScores>();
  readonly prefix = input('ability-');
  readonly edited = output<{ key: keyof AbilityScores; value: number | null }>();
  readonly abilities = DEFENSE_ABILITIES;
  private readonly helpers = inject(CharacterHelpersService);

  modifier(score?: number) {
    return this.helpers.formatSigned(this.helpers.modifierNumber(score));
  }

  adjust(key: keyof AbilityScores, delta: number) {
    this.edited.emit({ key, value: Math.max(0, (this.scores()[key] ?? 10) + delta) });
  }
}
