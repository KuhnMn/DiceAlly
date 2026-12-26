import { Component, inject, input, model, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { SpellFilterSectionComponent } from './spell-filter-section.component';
import { SpellSchoolFilterComponent } from './spell-school-filter.component';
import { SpellCastingTimeFilterComponent } from './spell-casting-time-filter.component';
import { SpellEffectFilterComponent } from './spell-effect-filter.component';
import { SPELL_SCHOOLS, SpellCastingTime, SpellSchool } from './models/spell-metadata';
import { SpellEffectFilter } from './content/spell-effects';
import { SourceBookNamesService } from './editor/source-book-names.service';

@Component({
  selector: 'app-spell-filters',
  imports: [NgTemplateOutlet, SpellFilterSectionComponent, SpellSchoolFilterComponent, SpellCastingTimeFilterComponent, SpellEffectFilterComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './spell-filters.component.html',
})
export class SpellFiltersComponent implements OnInit {
  readonly levels = model<number[]>([]);
  readonly schools = model<SpellSchool[]>([]);
  readonly castingTimes = model<SpellCastingTime[]>([]);
  readonly publications = model<string[]>([]);
  readonly effects = model<SpellEffectFilter>({});
  readonly ritual = model<boolean | null>(null);
  readonly concentration = model<boolean | null>(null);
  readonly showTraits = input(false);
  readonly traitOptions = [{ label: 'All', value: null }, { label: 'Yes', value: true }, { label: 'No', value: false }] as const;
  readonly availableLevels = input.required<readonly number[]>();
  readonly availableSchools = input<readonly typeof SPELL_SCHOOLS[number][]>(SPELL_SCHOOLS);
  readonly availablePublications = input<readonly string[]>([]);
  readonly disabled = input(false);
  readonly names = inject(SourceBookNamesService);
  ngOnInit() { void this.names.refresh(); }
  toggle<T>(selected: T[], option: T): T[] {
    return selected.includes(option) ? selected.filter(value => value !== option) : [...selected, option];
  }
}
