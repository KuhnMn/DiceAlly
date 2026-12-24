import { classDefinition } from '../content/class-adapter';
import { subclassFeatureLevel } from '../content/class-compatibility';
import { ContentRecord, normalize, object } from '../content/content.model';
import type { BrewSourceByKind } from '../content/generated/brew-source';
import type { SpellDefinition } from '../content/spell.model';

type ListReference = NonNullable<BrewSourceByKind['class']['classSpells']>[number];
type SpellMatch = (record: ContentRecord, spell: SpellDefinition) => boolean;
const same = (left: unknown, right: string) => typeof left === 'string' && normalize(left) === normalize(right);

function referenceMatch(ref: ListReference): SpellMatch {
  if (typeof ref === 'string') {
    const [name, source = 'PHB'] = ref.split('|');
    return record => same(record.name, name) && same(record.publication, source);
  }
  if ('groupName' in ref) {
    return (record, spell) => (!ref.spellSchools || !!spell.school && ref.spellSchools.includes(spell.school))
      && Array.isArray(record.data['groups']) && record.data['groups'].some(value => {
        const group = object(value);
        return same(group?.['name'], ref.groupName) && same(group?.['source'], ref.groupSource);
      });
  }
  if ('subclassName' in ref) {
    return (_, spell) => !!spell.memberships.fromSubclass?.some(entry =>
      same(entry.class.name, ref.className) && same(entry.class.source, ref.classSource)
      && same(entry.subclass.source, ref.subclassSource) && same(entry.subclass.shortName, ref.subclassShortName)
      && same(entry.subclass.name, ref.subclassName)
      && ('subSubclassName' in ref ? same(entry.subclass.subSubclass, ref.subSubclassName) : !entry.subclass.subSubclass));
  }
  const matches = (entry: { name: string; source: string }) => same(entry.name, ref.className) && same(entry.source, ref.classSource);
  return (_, { memberships }) => memberships.fromClassList.some(matches) || memberships.fromClassListVariant.some(matches);
}

/** Explicit memberships supplement the optional name-based import. They never prepare spells. */
export function wizardSpellLists(parent: ContentRecord, subclass: ContentRecord | undefined, level: number,
  records: ReadonlyMap<string, ContentRecord>): SpellMatch[] {
  const tests: SpellMatch[] = [];
  if (Array.isArray(parent.data['classSpells'])) {
    for (const ref of parent.data['classSpells'] as ListReference[]) tests.push(referenceMatch(ref));
  }
  if (!subclass) return tests;
  const definition = classDefinition(subclass);
  if (!definition.parent) return tests;
  const unlocks = classDefinition(parent).features.filter(feature => feature.gainSubclassFeature)
    .map(feature => records.get(feature.key)).filter(feature => feature?.kind === 'classFeature')
    .map(feature => classDefinition(feature!).level ?? 1);
  if (level < subclassFeatureLevel(unlocks.length ? Math.min(...unlocks) : 1, parent, subclass)) return tests;

  tests.push(referenceMatch({ className: definition.parent.name, classSource: definition.parent.source,
    subclassName: subclass.name, subclassShortName: definition.shortName ?? subclass.name, subclassSource: subclass.publication }));
  if (Array.isArray(subclass.data['subclassSpells'])) {
    for (const ref of subclass.data['subclassSpells'] as ListReference[]) tests.push(referenceMatch(ref));
  }
  return tests;
}
