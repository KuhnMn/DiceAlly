import { featureReference } from '../content/class-reference';
import { ContentRecord, object, string } from '../content/content.model';
import { rows } from '../content/foundry';
import { BONUS_ABILITIES } from '../models/ability-score-bonuses';
import { FormulaContext, quantity } from './foundry-values';

export function foundryCost(record: ContentRecord, sharedPool = false) {
  const targets = rows(record.foundry?.['activities']).flatMap(activity =>
    rows(object(activity['consumption'])?.['targets']).filter(t => t['type'] === 'itemUses' && (t['target'] || sharedPool)));
  const unique = new Map(targets.map(t => [JSON.stringify(t),t]));
  if (unique.size !== 1) return;
  const target = object(targets[0]['target']);
  const amount = quantity(targets[0]['value']);
  if (!amount) return;
  // Foundry omits the target when spending the owning feature's own uses.
  // Local trackers stay local unless the wizard has already created a shared pool.
  if (sharedPool && targets[0]['target'] === undefined && !record.data['consumes'])
    return {name:record.name, key:record.key, amount};
  if (!target) return;
  const name = string(object(target['consumes'])?.['name']);
  const kind = target['prop'];
  if (name) return {name,amount};
  if (kind !== 'classFeature' && kind !== 'subclassFeature') return;
  try {
    const uid = string(target['uid']);
    return {name:uid.split('|')[0], key:featureReference(uid,kind,{}).target, amount};
  } catch { return; }
}

export function combatHint(record: ContentRecord, context: FormulaContext) {
  const activities = rows(record.foundry?.['activities']);
  if (activities.length !== 1) return;
  const activity = activities[0];
  const activation = string(object(activity['activation'])?.['type']);
  const actionType = new Map([['action','ACTION'],['bonus','BONUS'],['reaction','REACTION']]).get(activation);
  const range = object(activity['range']);
  const feet = range?.['units'] === 'ft' && quantity(range['value']);
  const save = object(activity['save']);
  const dc = object(save?.['dc']);
  const abilities = save?.['ability'];
  const defense = BONUS_ABILITIES.find(a => Array.isArray(abilities) && abilities.length === 1 && abilities[0] === a.key);
  const ability = BONUS_ABILITIES.find(a => a.key === dc?.['calculation']);
  const score = ability && context.character?.abilityScores?.[ability.field];
  const difficulty = dc?.['formula'] ? quantity(dc['formula'],context)
    : typeof score === 'number' ? 8 + context.pb + Math.floor((score - 10) / 2) : undefined;
  const hitOrDc = difficulty && defense ? 'DC ' + difficulty + ' ' + defense.label : undefined;
  const parts = rows(object(activity['damage'])?.['parts']);
  const part = parts.length === 1 ? parts[0] : object(activity['healing']);
  const dice = quantity(part?.['number']), faces = quantity(part?.['denomination']);
  const bonus = part?.['bonus'] ? quantity(part['bonus'],context) : 0;
  const types = part?.['types'];
  const damageOrHeal = dice && faces && bonus !== undefined && !part?.['custom']
    && !object(part?.['scaling'])?.['mode'] && Array.isArray(types) && types.length === 1
    ? dice + 'd' + faces + (bonus ? ' + ' + bonus : '') + ' ' + string(types[0]) : undefined;
  if (actionType || feet || hitOrDc || damageOrHeal)
    return {actionType,range: feet ? feet + ' ft' : undefined,hitOrDc,damageOrHeal};
  return;
}
