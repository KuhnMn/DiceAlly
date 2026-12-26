import { WizardOriginComponent } from './wizard-origin.component';
import { CreatorSectionComponent } from './creator-section.component';
import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule, ControlContainer, NgForm } from '@angular/forms';
import { ProficienciesEditorModel } from './proficiencies-editor-model';
import { OtherProficienciesComponent } from './other-proficiencies.component';
import { MasonryCardsDirective } from './masonry-cards.directive';
import { InfoButtonComponent } from '../info-button.component';

@Component({
  selector: 'app-editor-proficiencies',
  imports: [WizardOriginComponent, CreatorSectionComponent, FormsModule, OtherProficienciesComponent, MasonryCardsDirective, InfoButtonComponent],
  templateUrl: './proficiencies-editor.component.html',
  styleUrls: ['./editor.css', './editor-proficiencies.css'],
  host: { class: 'block min-w-0 space-y-4' },
  // Keep the controls in the shell's form, including validation and submit behavior.
  changeDetection: ChangeDetectionStrategy.Eager,
  viewProviders: [{ provide: ControlContainer, useExisting: NgForm }],
})
export class ProficienciesEditorComponent {
  readonly model = input.required<ProficienciesEditorModel>();
}
