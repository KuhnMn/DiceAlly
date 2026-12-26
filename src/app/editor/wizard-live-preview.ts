import { Injectable, inject } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { spellRecordClasses } from '../content/spell-adapter';
import { ExportedCharacter, WizardOrigin } from '../models/character.model';
import { activeContentRevision } from './active-content-revision';
import { SourceBookFilterService } from './source-book-filter.service';
import { seedWizardIdentity } from './wizard-seed';
import { seedResourceImports } from './wizard-resources';
import { wizardBonuses } from './wizard-ability-bonuses';
import { readWizardValue } from './wizard-prefill';
import { RECOVERY_OPTIONS } from './recovery-options';
import { RESOURCE_RECOVERY_OPTIONS } from '../models/source-resources';
import { FeatureUses } from '../models/character.model';
import { valueLabel } from './wizard-review';

export interface LiveHint { text: string; origins?: WizardOrigin[]; calculation?: string }
type Result = Map<string, LiveHint> | string;

@Injectable()
export class WizardLivePreview {
  private books = inject(SourceBookFilterService);
  private cache = new IndexedDbContentCache();
  private memo?: { sheet: ExportedCharacter; filters: string; result: Promise<Result> };
  invalidate() { this.memo = undefined; }

  async hint(sheet: ExportedCharacter, path: string[]): Promise<LiveHint> {
    if (!sheet.creatorWizard && !sheet.classes?.length) return { text: '' };
    const filters = JSON.stringify([this.books.selected(), this.books.hideReprinted(), this.books.hideReskinned()]);
    if (sheet !== this.memo?.sheet || filters !== this.memo.filters) {
      this.memo = { sheet, filters, result: this.calculate(structuredClone(sheet)).catch(() => 'Wizard preview unavailable.') };
    }
    const result = await this.memo.result;
    return typeof result === 'string' ? { text: result } : result.get(JSON.stringify(path)) ?? { text: 'No active wizard suggestion.' };
  }

  private async calculate(sheet: ExportedCharacter): Promise<Result> {
    const saved = sheet.creatorWizard;
    const pinned = (await this.cache.revisions('development-local')).find(r => r.revision.id === saved?.revisionId && r.revision.status === 'ready');
    const revision = pinned?.revision ?? await activeContentRevision(this.cache);
    if (!revision) return 'Import a library to see current suggestions.';
    const [content, tools, { previewClassWizard }] = await Promise.all([
      this.cache.categories(revision.id, ['class','subclass','classFeature','subclassFeature','feat','optionalfeature','species','background','spell']),
      this.cache.tools(revision.id), import('./class-wizard-preview')
    ]);
    const records = new Map([...content, ...tools].map(r => [r.key, r]));
    const state = structuredClone(saved ?? { revisionId: revision.id, classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] });
    state.revisionId = revision.id;
    seedWizardIdentity(sheet, state, records, () => content.filter(r => r.kind === 'spell' && this.books.allowsRecord(r))
      .flatMap(r => spellRecordClasses(r).filter(c => this.books.allows(c.source ?? r.publication)).map(c => c.name)));
    const build = () => previewClassWizard(sheet, state, revision, records, this.books.selected(), [], r => this.books.isVisible(r));
    let proposal = build();
    if (proposal.resourceColumns.length) {
      seedResourceImports(sheet, state, proposal.resourceColumns);
      proposal = build();
    }
    if (proposal.errors.length || proposal.unresolved.length || wizardBonuses(proposal.sheet).some(b => b.pending))
      return 'Finish wizard choices to see current suggestions.';
    const result = new Map<string, LiveHint>();
    for (const grant of proposal.values) {
      const current = readWizardValue(sheet, grant.path);
      const delta = typeof current === 'number' && typeof grant.value === 'number' ? grant.value - current : 0;
      const hp = grant.path[1] === 'maxHp';
      const text = state.options[grant.scope] === false ? 'Section disabled.'
        : hp && proposal.hpErrors.length ? 'Check HP rolls in the wizard.'
        : 'Wizard suggests ' + valueLabel(grant.value) + (delta ? ' (' + (delta > 0 ? '+' : '') + delta + ')' : '');
      const entry = grant.value as { uses?: FeatureUses[]; recovery?: string } | undefined;
      const details = grant.path[0] === 'resources'
        ? RESOURCE_RECOVERY_OPTIONS.find(option => option.value === entry?.recovery)?.label
        : ['features','species','spells'].includes(grant.path[0]) && Array.isArray(entry?.uses)
          ? entry.uses.map(use => [use.tag,valueLabel(use.total),
            RECOVERY_OPTIONS.find(o => o.value === use.freeUsesRegainCondition)?.label].filter(Boolean).join(' · ')).join(', ') : '';
      result.set(JSON.stringify(grant.path), { text: details && text.startsWith('Wizard suggests') ? text + ' · ' + details : text, origins: grant.origins,
        calculation: hp && !proposal.hpErrors.length ? proposal.hpContributions.map(c =>
          c.label + ' · ' + c.rolls.join(' + ') + ' + ' + c.level + ' × (' + c.constitutionModifier + ' CON + ' + c.extraHpPerLevel + ' extra) = ' + c.total).join(' · ') : undefined });
    }
    return result;
  }
}
