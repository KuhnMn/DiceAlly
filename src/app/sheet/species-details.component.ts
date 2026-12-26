import { Component, computed, input, ChangeDetectionStrategy } from '@angular/core';
import { speciesMovementText, speciesSenseRanges, speciesTraitText } from '../content/species-compatibility';
import { EntryRendererComponent } from '../entries/entry-renderer.component';
import { SpeciesEntity } from '../models/character.model';
import { formatSizeNames } from '../size-names';

@Component({
  selector: 'app-species-details',
  imports: [EntryRendererComponent],
  host: { class: 'block space-y-3' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (entity(); as value) {
      <dl class="flex flex-wrap gap-x-4 gap-y-2 rounded-lg bg-surface-container p-3 text-sm">
        @if (size(); as label) { <div><dt class="font-semibold">Size</dt><dd>{{ label }}</dd></div> }
        <div><dt class="font-semibold">Speed</dt><dd>{{ movementText(value) }}</dd></div>
        @if (creatureTypes(); as types) { <div><dt class="font-semibold">Creature Type</dt><dd class="capitalize">{{ types }}</dd></div> }
        @for (sense of senses(); track sense.sense) { <div><dt class="font-semibold">{{ sense.label }}</dt><dd>{{ sense.rangeFeet }} ft.</dd></div> }
      </dl>
      @if (showEntries()) { <app-entry-renderer [entries]="value.entries ?? []" /> }
    }
  `,
})
export class SpeciesDetailsComponent {
  readonly entity = input<SpeciesEntity | null>();
  readonly showEntries = input(true);
  readonly size = computed(() => formatSizeNames(this.entity()?.size));
  readonly senses = computed(() => speciesSenseRanges(this.entity()));
  readonly creatureTypes = computed(() => {
    const entity = this.entity();
    return entity?.definition ? speciesTraitText(entity.definition.creatureTypes) : entity?.creatureTypes?.join(', ');
  });
  readonly movementText = speciesMovementText;
}
