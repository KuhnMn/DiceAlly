import { ContentRecord, JsonObject, normalize, object, string } from '../content/content.model';
import { rows } from '../content/foundry';
import { BONUS_ABILITIES } from '../models/ability-score-bonuses';
import { CharacterData, FeatureUses } from '../models/character.model';
import { UsesTotal } from '../models/uses-total';

export interface FormulaContext {
  level: number;
  pb: number;
  character?: CharacterData;
  parent?: ContentRecord;
  subclass?: ContentRecord;
}

function reference(token: string, context: FormulaContext): number {
  const { level, pb, parent, subclass, character } = context;
  if (token === 'PB' || token === '@prof') return pb;
  if (token === '<$level$>') return level;
  const slug = (record?: ContentRecord) => normalize(record?.name ?? '').replace(/ +/g,'-');
  if (parent && token === '@classes.' + slug(parent) + '.levels') return level;
  const ability = BONUS_ABILITIES.find(a => token === '@abilities.' + a.key + '.mod');
  const score = ability && character?.abilityScores?.[ability.field];
  if (typeof score === 'number') return Math.floor((score - 10) / 2);
  const [,owner,id] = /^@scale\.([\w-]+)\.([\w-]+)$/.exec(token) ?? [];
  const source = [parent,subclass].find(r => r && slug(r) === owner);
  const scales = rows(source?.foundry?.['advancement']).filter(a => a['type'] === 'ScaleValue')
    .filter(a => {
      const config = object(a['configuration']);
      const identifier = config?.['identifier'] ?? normalize(string(a['title'])).replace(/ +/g,'-');
      return identifier === id && config?.['type'] === 'number';
    }).map(a => object(a['configuration']));
  const scale = scales.length === 1 && object(scales[0]?.['scale']);
  if (scale) for (let i = Math.min(20,level); i >= 1; i--) {
    const value = object(scale[i])?.['value'];
    if (typeof value === 'number') return value;
  }
  return NaN;
}

/** Bounded arithmetic grammar. Never execute expressions from a library. */
export function quantity(raw: unknown, context?: FormulaContext): number | undefined {
  const valid = (n: number) => Number.isSafeInteger(n) && n > 0 ? n : undefined;
  if (typeof raw === 'number') return valid(raw);
  if (typeof raw !== 'string' || raw.length > 256) return;
  if (/^\d+$/.test(raw)) return valid(Number(raw));
  if (!context) return;
  const tokens = raw.match(/<\$level\$>|@[\w.-]+|\w+|[^\s]/g) ?? [];
  let pos = 0;
  function atom(): number {
    const t = tokens[pos++];
    if (!t) return NaN;
    if (/^\d+$/.test(t)) return Number(t);
    if (t === '(') {
      const n = sum();
      return tokens[pos++] === ')' ? n : NaN;
    }
    if (['floor','ceil','sign','max','min'].includes(t) && tokens[pos++] === '(') {
      const x = sum();
      if (t === 'max' || t === 'min') {
        if (tokens[pos++] !== ',') return NaN;
        const y = sum();
        return tokens[pos++] === ')' ? Math[t](x,y) : NaN;
      }
      return tokens[pos++] === ')' ? Math[t as 'floor'|'ceil'|'sign'](x) : NaN;
    }
    return reference(t,context!);
  }
  function product() {
    let n = atom();
    while (tokens[pos] === '*' || tokens[pos] === '/') n *= tokens[pos++] === '*' ? atom() : 1 / atom();
    return Number.isFinite(n) ? n : NaN;
  }
  function sum() {
    let n = product();
    while (tokens[pos] === '+' || tokens[pos] === '-') n += tokens[pos++] === '+' ? product() : -product();
    return n;
  }
  const n = sum();
  return pos === tokens.length ? valid(n) : undefined;
}
export function limit(raw: unknown, context?: FormulaContext): UsesTotal | undefined {
  if (raw === '@prof' || raw === 'PB') return {kind:'proficiency-bonus',multiplier:1};
  if (/^2\s*\*\s*(PB|@prof)$/.test(string(raw))) return {kind:'proficiency-bonus',multiplier:2};
  const ability = BONUS_ABILITIES.find(a => raw === '@abilities.' + a.key + '.mod');
  if (ability) return {kind:'ability-modifier',ability:ability.field};
  const value = quantity(raw,context);
  return value ? {kind:'fixed',value} : undefined;
}
export function recovery(raw: unknown) {
  const rules = rows(raw);
  if (!Array.isArray(raw) || rules.length !== raw.length) return;
  const long = rules.some(r => r['period'] === 'lr' && r['type'] === 'recoverAll');
  if (long && rules.length === 2 && rules.some(r => r['period'] === 'sr' && r['type'] === 'formula' && String(r['formula']) === '1')) return 'SHORT_REST_ONE';
  if (rules.length !== 1) return;
  if (long) return 'LONG_REST';
  if (rules[0]['period'] === 'sr' && rules[0]['type'] === 'recoverAll') return 'SHORT_REST';
  return;
}
export function foundryUses(data?: JsonObject, context?: FormulaContext): FeatureUses[] {
  const uses: FeatureUses[] = [];
  for (const row of data ? [data,...rows(data['traits'])] : []) {
    const system = object(row['system']);
    const nested = object(system?.['uses']);
    const add = (max: unknown, rest: unknown, tag: string) => {
      const total = limit(max, context);
      const freeUsesRegainCondition = rest == null || (Array.isArray(rest) && !rest.length) ? 'LONG_REST' : recovery(rest);
      if (total && freeUsesRegainCondition && !uses.some(u => u.tag === tag))
        uses.push({tag,total,used:0,freeUsesRegainCondition});
    };
    const max = system?.['uses.max'] ?? nested?.['max'];
    const rest = system?.['uses.recovery'] ?? nested?.['recovery'];
    // A paid restore returns a charge to this feature, not to the named external pool.
    const paidRestore = max == null && rows(row['activities']).some(action => {
      const targets = rows(object(action['consumption'])?.['targets']);
      return targets.some(t => t['type'] === 'itemUses' && !t['target'] && Number(t['value']) === -1)
        && targets.some(t => t['type'] === 'itemUses' && object(t['target']) && quantity(t['value']));
    });
    if (paidRestore && !rows(row['activities']).some(action => object(action['uses'])?.['max'] != null))
      add(1, rest, 'Free Use');
    else add(max, rest, string(row['name']));
    for (const action of rows(row['activities'])) {
      const pool = object(action['uses']);
      if (pool && (pool['recovery'] || rows(object(action['consumption'])?.['targets']).some(t => t['type'] === 'activityUses'))) {
        const name = string(action['name'],string(row['name']));
        add(pool['max'],pool['recovery'],name);
      }
    }
  }
  return uses;
}
