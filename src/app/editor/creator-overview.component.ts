import { WizardOriginComponent } from './wizard-origin.component';
import { Component, OnInit, computed, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { abilityScoreFormula } from '../models/ability-score-bonuses';
import { ExportedCharacter } from '../models/character.model';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { UiIconComponent } from '../ui-icon.component';
import { DEFENSE_ABILITIES } from './basic-info';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { creatorPages, creatorReview, CreatorTarget, wizardComparison } from './creator-overview';
import { creatorChanges } from './creator-changes';
import { EDITOR_PAGES } from './editor-pages';

export type OverviewView = 'Pages' | 'Values' | 'Review';

// Each opening gets a new snapshot of the editor inputs. No work on normal keystrokes.
@Component({
  selector: 'app-creator-overview',
  imports: [WizardOriginComponent, CatalogDialogComponent, UiIconComponent],
  templateUrl: './creator-overview.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './creator-overview.component.css',
})
export class CreatorOverviewComponent implements OnInit {
  readonly initial = input<OverviewView>('Pages');
  ngOnInit() { this.view.set(this.initial()); }
  readonly sheet = input.required<ExportedCharacter>();
  readonly current = input.required<number>();
  readonly view = signal<OverviewView>('Pages');
  readonly views = ['Pages', 'Values', 'Review'] as const;
  readonly go = output<CreatorTarget>();
  readonly closed = output<void>();
  readonly wizard = output<void>();
  readonly canEdit = input(true);
  readonly helpers = inject(CharacterHelpersService);
  readonly character = computed(() => this.sheet().character!);
  readonly subtitle = computed(() => {
    const sheet = this.sheet();
    return [sheet.character?.name, sheet.species?.name, sheet.classes?.map(entry => entry.name).join(' / ')].filter(Boolean).join(' · ');
  });
  readonly groups = computed(() => creatorPages(this.sheet(), this.helpers));
  readonly saved = input<string>();
  readonly changes = computed(() => {
    const saved = this.saved();
    return saved ? creatorChanges(saved, this.sheet()) : [];
  });
  readonly review = computed(() => creatorReview(this.sheet()));
  readonly edited = output<void>();
  private readonly revision = signal(0);
  refreshHistory() { this.revision.update(value => value + 1); this.edited.emit(); }
  readonly history = computed(() => { this.revision(); return wizardComparison(this.sheet()); });
  readonly wizardGroups = computed(() => EDITOR_PAGES.map(page => ({
    page, entries: this.history().filter(entry => entry.page === page)
  })).filter(group => group.entries.length));
  readonly hpStatus = computed(() => this.history().find(row => row.path[0] === 'character' && row.path[1] === 'maxHp')?.status);
  readonly armor = computed(() => this.helpers.calculateArmorClass(this.character(), this.sheet().inventory ?? []));
  readonly scores = computed(() => DEFENSE_ABILITIES.map(({ key, label }) => ({
    label, formula: abilityScoreFormula(this.sheet(), key),
    save: this.helpers.savingThrowCalculation(this.character(), key, this.sheet().inventory)
  })));
}
