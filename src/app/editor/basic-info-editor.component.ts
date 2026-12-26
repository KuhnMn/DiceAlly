import { WizardOriginComponent } from './wizard-origin.component';
import { MasonryCardsDirective } from './masonry-cards.directive';
import { CreatorSectionComponent } from './creator-section.component';
import { Component, TemplateRef, input, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule, ControlContainer, NgForm } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { UiIconComponent } from '../ui-icon.component';
import { BasicInfoEditorModel } from './basic-info-editor-model';
import { InfoButtonComponent } from '../info-button.component';
import { BackgroundEditorComponent } from './background-editor.component';
import { ClassesEditorComponent } from './classes-editor.component';

@Component({
  selector: 'app-editor-basic-info',
  imports: [WizardOriginComponent, MasonryCardsDirective, CreatorSectionComponent, FormsModule, NgTemplateOutlet, UiIconComponent, InfoButtonComponent, BackgroundEditorComponent, ClassesEditorComponent],
  templateUrl: './basic-info-editor.component.html',
  styleUrls: ['./editor.css', './editor-steppers.css', './editor-proficiencies.css'],
  host: { class: 'block min-w-0 space-y-4' },
  // Keep the controls in the shell's form, including validation and submit behavior.
  changeDetection: ChangeDetectionStrategy.Eager,
  viewProviders: [{ provide: ControlContainer, useExisting: NgForm }],
})
export class BasicInfoEditorComponent {
  readonly scores = input<TemplateRef<unknown>>();
  readonly model = input.required<BasicInfoEditorModel>();
}
