import { CreatorSectionComponent } from './creator-section.component';
import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { AbilityScoreGridComponent } from './ability-score-grid.component';
import { UiIconComponent } from '../ui-icon.component';
import { AbilityScoresEditorModel } from './ability-scores-editor-model';
import { AbilityBonusEditorComponent } from './ability-bonus-editor.component';

@Component({
  selector: 'app-editor-ability-scores',
  imports: [CreatorSectionComponent, AbilityScoreGridComponent, UiIconComponent, AbilityBonusEditorComponent],
  templateUrl: './ability-scores-editor.component.html',
  styleUrls: ['./editor.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { style: 'display: contents' },
})
export class AbilityScoresEditorComponent {
  readonly model = input.required<AbilityScoresEditorModel>();
}
