import type { RecognizedItem } from '../contract';
import { normalizeFoodName } from '../meals/fdc';
import type { Adjudications, Meal, ReferenceItem } from '../meals/meal-set';

const singular = (word: string): string => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const wordsOf = (name: string): string[] => normalizeFoodName(name).split(' ').filter(Boolean).map(singular);
const nameKey = (name: string): string => wordsOf(name).join(' ');
const containsAll = (outer: readonly string[], inner: readonly string[]): boolean => inner.length > 0 && inner.every((word) => outer.includes(word));

export function acceptedFdcIds(item: ReferenceItem): number[] {
  return [...item.acceptableFdcIds, ...(item.components?.length === 1 ? [item.components[0].fdcId] : [])];
}

/** Strongest evidence first. Each test pairs one recognized item with one reference item. */
const tests: readonly ((recognized: RecognizedItem, reference: ReferenceItem) => boolean)[] = [
  ({ name }, reference) => [reference.name, ...reference.aliases].some((alias) => nameKey(alias) === nameKey(name)),
  ({ grounding }, reference) => grounding.kind === 'direct' && acceptedFdcIds(reference).includes(grounding.source.fdcId),
  ({ name }, reference) => [reference.name, ...reference.aliases].some((alias) => containsAll(wordsOf(name), wordsOf(alias)) || containsAll(wordsOf(alias), wordsOf(name))),
];

/**
 * Which reference item each recognized item is, or null. The owner's ruling on a name wins, and is keyed by meal and
 * name only, so it applies equally to both providers. Otherwise items pair one to one.
 */
export function align(meal: Meal, items: readonly RecognizedItem[], adjudications: Adjudications): (string | null)[] {
  const rulings = items.map((item) => rulingFor(meal, item.name, adjudications));
  const result: (string | null)[] = rulings.map((ruling) => ruling?.itemId ?? null);
  const taken = new Set(result);
  for (const matches of tests) {
    items.forEach((item, index) => {
      if (rulings[index] || result[index] !== null) return;
      const reference = meal.items.find((candidate) => !taken.has(candidate.id) && matches(item, candidate));
      if (!reference) return;
      result[index] = reference.id;
      taken.add(reference.id);
    });
  }
  return result;
}

const rulingFor = (meal: Meal, name: string, { rulings }: Adjudications) =>
  rulings.find((ruling) => ruling.meal === meal.id && nameKey(ruling.recognized) === nameKey(name));

/**
 * The item a meal's correction sentence is sent about: the one it was written for or, when that item was
 * misidentified, the largest item that matches nothing. Null when no item can carry it.
 */
export function correctionTarget(meal: Meal, items: readonly RecognizedItem[], adjudications: Adjudications): number | null {
  const alignment = align(meal, items, adjudications);
  const intended = alignment.indexOf(meal.correction.itemId);
  if (intended !== -1) return intended;
  const strays = items.map((item, index) => ({ index, grams: item.portion.grams ?? 0 })).filter(({ index }) => alignment[index] === null);
  return strays.sort((a, b) => b.grams - a.grams)[0]?.index ?? null;
}

export interface UnplacedName { meal: string; recognized: string; choices: string[] }

/** Names neither the matcher nor the owner has placed. No provider is named, so rulings stay blind. */
export function unplacedNames(meal: Meal, items: readonly RecognizedItem[], adjudications: Adjudications): UnplacedName[] {
  const alignment = align(meal, items, adjudications);
  return items.filter((item, index) => alignment[index] === null && !rulingFor(meal, item.name, adjudications))
    .map((item) => ({ meal: meal.id, recognized: item.name, choices: meal.items.map((reference) => reference.id) }));
}
