import { CreatorSectionComponent } from './creator-section.component';
import { Component, input } from '@angular/core';
import { FormsModule, ControlContainer, NgForm } from '@angular/forms';
import { UiIconComponent } from '../ui-icon.component';
import { AbilityScoresEditorModel } from './ability-scores-editor-model';
import { AbilityBonusEditorComponent } from './ability-bonus-editor.component';

@Component({
  selector: 'app-editor-ability-scores',
  imports: [CreatorSectionComponent, FormsModule, UiIconComponent, AbilityBonusEditorComponent],
  templateUrl: './ability-scores-editor.component.html',
  styleUrls: ['./editor.css', './editor-steppers.css'],
  host: { style: 'display: contents' },
  // Keep the controls in the shell's form, including validation and submit behavior.
  viewProviders: [{ provide: ControlContainer, useExisting: NgForm }],
})
export class AbilityScoresEditorComponent {
  readonly model = input.required<AbilityScoresEditorModel>();
}
