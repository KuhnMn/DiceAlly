import { canonicalClassRecord, classDefinition } from '../content/class-adapter';
import { ContentRecord, JsonObject } from '../content/content.model';
import { ClassCasting } from '../content/class.model';
import { subclassFeatureLevel, subclassFeatureMatchesClass, subclassMatchesClass } from '../content/class-compatibility';
import { FeatureEntryPlan, featureEntryPlan } from '../content/class-reference';
import { isCompleteSelection } from './spell-choice';
import { CasterProgression, ClassLevelInput } from './level-rules';

export interface ContentRulesIndex {
  sourceIdentity: string;
  revisionId: string;
  records: ReadonlyMap<string, ContentRecord>;
}
export interface ContentClassSelection {
  selectionId: string;
  classKey: string;
  subclassKey?: string;
  level: number;
}
export interface FeatureGrant {
  // A grant explains why the character has a feature; several grants can share one instance.
  id: string;
  selectionId: string;
  ownerKey: string;
  role: 'classFeature' | 'subclassFeature' | 'optionalfeature';
  /** Acquisition level when a legacy subclass is used with a revised class. */
  level?: number;
}
export interface FeatureInstance {
  id: string;
  sourceIdentity: string;
  revisionId: string;
  contentKey: string;
  manual: boolean;
  grants: FeatureGrant[];
  snapshot: ContentRecord;
  customization: JsonObject;
}
export interface FeaturePreview {
  canAccept: boolean;
  classInputs: ClassLevelInput[];
  instances: FeatureInstance[];
  removed: FeatureInstance[];
  diagnostics: { selectionId?: string; message: string }[];
  choices: FeatureAcquisitionChoice[];
  unresolved: FeatureAcquisitionChoice[];
}
export interface FeatureAcquisitionChoice {
  id: string;
  selectionId: string;
  ownerKey: string;
  label: string;
  count: number;
  candidates: { value: string; label: string }[];
}
const CASTERS: Record<NonNullable<ClassCasting['progression']>, CasterProgression> = { full: 'full', '1/2': 'half', '1/3': 'third', artificer: 'artificer', pact: 'pact' };
/** Pure selection preview over pinned records and explicit class/subclass compatibility. */
export function deriveClassFeatures(selections: ContentClassSelection[], index: ContentRulesIndex,
  previous: FeatureInstance[] = [], suppressedGrantIds: readonly string[] = [],
  answers: Readonly<Record<string, readonly string[]>> = {}): FeaturePreview {
  const diagnostics: FeaturePreview['diagnostics'] = [];
  const classInputs: ClassLevelInput[] = [];
  const wanted = new Map<string, { record: ContentRecord; grants: FeatureGrant[] }>();
  const choices = new Map<string, FeatureAcquisitionChoice>();
  const ids = new Set<string>(); const classes = new Set<string>(); const suppressed = new Set(suppressedGrantIds);
  const report = (selectionId: string, message: string) => diagnostics.push({ selectionId, message });
  if (!index.sourceIdentity || !index.revisionId) diagnostics.push({ message: 'Content source and pinned revision are required.' });
  if (!selections.length || selections.reduce((sum, s) => sum + s.level, 0) > 20) diagnostics.push({ message: 'Select classes totaling 1–20 levels.' });
  for (const selection of selections) {
    if (!selection.selectionId || ids.has(selection.selectionId) || classes.has(selection.classKey)) {
      report(selection.selectionId, 'Class selection IDs and selected classes must be unique.'); continue;
    }
    ids.add(selection.selectionId); classes.add(selection.classKey);
    if (!Number.isInteger(selection.level) || selection.level < 1 || selection.level > 20) {
      report(selection.selectionId, 'Invalid class level.'); continue;
    }
    try {
      const parent = index.records.get(selection.classKey);
      if (!parent || parent.kind !== 'class') { report(selection.selectionId, 'Selected class is missing or has the wrong kind.'); continue; }
      const subclass = selection.subclassKey ? index.records.get(selection.subclassKey) : undefined;
      if (selection.subclassKey && (!subclass || subclass.kind !== 'subclass'
        || !subclassMatchesClass(subclass, parent))) {
        report(selection.selectionId, 'Selected subclass is missing or belongs to a different class/publication.'); continue;
      }
      const parentDefinition = classDefinition(parent);
      const subclassLevels = parentDefinition.features.filter(reference => reference.gainSubclassFeature).map(reference => {
        const feature = index.records.get(reference.key);
        return feature?.kind === 'classFeature' && classDefinition(feature).parent?.key === parent.key ? classDefinition(feature).level : undefined;
      }).filter((level): level is number => Number.isInteger(level)).sort((a, b) => a - b);
      const die = parentDefinition.hitDice;
      if (!die || die.number !== 1 || ![4,6,8,10,12].includes(die.faces)) {
        report(selection.selectionId, 'Class hit-die definition requires a supported handler.'); continue;
      }
      const classCaster = parentDefinition.casting.progression; const subclassCaster = subclass ? classDefinition(subclass).casting.progression : undefined;
      // A subclass can supply casting to a noncaster; do not double-count a casting class.
      if (classCaster && subclassCaster && classCaster !== subclassCaster) {
        report(selection.selectionId, 'Conflicting class/subclass casting progressions require a handler.'); continue;
      }
      const casterToken = subclassCaster || classCaster;
      const caster = !casterToken ? 'none' : CASTERS[casterToken];
      if (!caster) { report(selection.selectionId, 'Unsupported casting progression.'); continue; }
      classInputs.push({ selectionId: selection.selectionId, level: selection.level, hitDie: die.faces as ClassLevelInput['hitDie'], caster });
      for (const owner of [parent, ...(subclass ? [subclass] : [])]) {
        const role = owner.kind === 'class' ? 'classFeature' : 'subclassFeature';
        const ownerDefinition = classDefinition(owner);
        const pending = ownerDefinition.features.map(reference => ({ key: reference.key, acquiredAt: 0,
          explicitlyReferenced: false, selectedByUser: false }));
        const visited = new Map<string, number>();
        for (let position = 0; position < pending.length; position++) {
          const { key, acquiredAt, explicitlyReferenced, selectedByUser } = pending[position];
          const record = index.records.get(key);
          if (!record || record.kind !== role) { report(selection.selectionId, `Missing qualified feature: ${key}`); continue; }
          if (record.data['isClassFeatureVariant'] === true && !selectedByUser) continue;
          const definition = classDefinition(record);
          if (role === 'classFeature' && definition.parent?.key !== parent.key) {
            report(selection.selectionId, `Feature belongs to a different class: ${key}`); continue;
          }
          if (role === 'subclassFeature' && !subclassFeatureMatchesClass(record, parent, owner, explicitlyReferenced)) {
            report(selection.selectionId, `Feature belongs to a different subclass: ${key}`); continue;
          }
          const sourceLevel = definition.level;
          if (typeof sourceLevel !== 'number' || !Number.isInteger(sourceLevel) || sourceLevel < 0 || sourceLevel > 20) {
            report(selection.selectionId, `Invalid feature level: ${key}`); continue;
          }
          let level = Math.max(acquiredAt, role === 'subclassFeature' ? subclassFeatureLevel(sourceLevel, parent, owner) : sourceLevel);
          if (level > selection.level) continue;
          const grantId = JSON.stringify(['feature-grant', index.sourceIdentity, selection.selectionId, owner.key, role, key]);
          if (suppressed.has(grantId)) continue;
          if (role === 'subclassFeature' && record.data['isGainAtNextFeatureLevel'] === true) {
            const nextLevel = subclassLevels.find(candidate => candidate > subclassFeatureLevel(sourceLevel, parent, owner));
            if (nextLevel === undefined) {
              report(selection.selectionId, `Deferred subclass feature handler requires the next gainSubclassFeature level: ${key}`); continue;
            }
            level = Math.max(level, nextLevel);
            if (level > selection.level) continue;
            const id = JSON.stringify(['deferred-feature', index.sourceIdentity, selection.selectionId, owner.key, key]);
            choices.set(id, { id, selectionId: selection.selectionId, ownerKey: owner.key,
              label: `${record.name} · Optional at Level ${nextLevel}`, count: 1,
              candidates: [{ value: key, label: `Add ${record.name}` },
                { value: JSON.stringify(['skip-feature', key]), label: 'Do not add' }] });
            if (!isCompleteSelection(answers[id] ?? [], 1, choices.get(id)!.candidates.map(candidate => candidate.value))
              || answers[id][0] !== key) continue;
          }
          if ((visited.get(key) ?? Infinity) <= level) continue;
          visited.set(key, level);
          const grant: FeatureGrant = { id: grantId,
            selectionId: selection.selectionId, ownerKey: owner.key, role,
            ...(level !== sourceLevel ? { level } : {}) };
          const entry = wanted.get(key) ?? { record, grants: [] };
          const existingGrant = entry.grants.findIndex(g => g.id === grant.id);
          if (existingGrant < 0) entry.grants.push(grant);
          else entry.grants[existingGrant] = grant;
          wanted.set(key, entry);
          const expand = (plan: FeatureEntryPlan, selectedByUser = false) => {
            for (const reference of plan.references) {
              pending.push({ key: reference.target, acquiredAt: level, explicitlyReferenced: true, selectedByUser });
            }
            for (const choice of plan.choices) {
              const id = JSON.stringify(['feature-choice', index.sourceIdentity, selection.selectionId, owner.key, key, choice.id]);
              choices.set(id, { id, selectionId: selection.selectionId, ownerKey: key,
                label: `${record.name}: ${choice.label}`, count: choice.count,
                candidates: choice.options.map(({ value, label }) => ({ value, label })) });
              const answer = answers[id] ?? [];
              if (isCompleteSelection(answer, choice.count, choice.options.map(option => option.value))) {
                for (const option of choice.options) if (answer.includes(option.value)) expand(option.plan, true);
              }
            }
          };
          expand(featureEntryPlan(record, role));
        }
      }
    } catch (error) { report(selection.selectionId, String(error)); }
  }
  const instances = structuredClone(previous.filter(instance => instance.manual || instance.sourceIdentity !== index.sourceIdentity).map(instance => ({ ...instance,
    grants: instance.sourceIdentity === index.sourceIdentity ? [] : instance.grants })));
  if (new Set(previous.map(p => p.id)).size !== previous.length) diagnostics.push({ message: 'Feature instance IDs must be unique.' });
  for (const [key, { record, grants }] of wanted) {
    const matching = previous.filter(p => p.contentKey === key && p.sourceIdentity === index.sourceIdentity);
    if (matching.length > 1) { diagnostics.push({ message: `Ambiguous existing feature instances: ${key}` }); continue; }
    const existing = matching[0];
    if (existing && existing.revisionId !== index.revisionId) {
      diagnostics.push({ message: `Explicit content-update preview required for ${key}.` }); continue;
    }
    const instance: FeatureInstance = existing ? { ...structuredClone(existing), grants: structuredClone(grants) }
      : { id: JSON.stringify(['feature-instance', index.sourceIdentity, key]), sourceIdentity: index.sourceIdentity,
        revisionId: index.revisionId, contentKey: key, manual: false, grants: structuredClone(grants), snapshot: canonicalClassRecord(record), customization: {} };
    const position = instances.findIndex(p => p.id === instance.id);
    if (position >= 0 && (instances[position].contentKey !== instance.contentKey || instances[position].sourceIdentity !== instance.sourceIdentity)) {
      diagnostics.push({ message: `Feature instance ID collision: ${instance.id}` }); continue;
    }
    if (position < 0) instances.push(instance); else instances[position] = instance;
  }
  const retained = new Set(instances.map(i => i.id));
  const availableChoices = [...choices.values()];
  const unresolved = availableChoices.filter(choice => !isCompleteSelection(answers[choice.id] ?? [], choice.count, choice.candidates.map(candidate => candidate.value)));
  // Invalid references never produce an apparently usable partial replacement of existing features.
  return { canAccept: diagnostics.length === 0 && unresolved.length === 0, classInputs, choices: availableChoices, unresolved,
    instances: diagnostics.length ? structuredClone(previous) : instances,
    removed: diagnostics.length ? [] : structuredClone(previous.filter(p => !retained.has(p.id))), diagnostics };
}
