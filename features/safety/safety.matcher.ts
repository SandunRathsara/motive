import type { TextWarningSignId } from '@/lib/contracts/warning-signs';
import { phrasePatterns } from './safety.phrases';

/**
 * SAFE-4 precedence. One card shows, for the first matching sign in this order. Chest pain, fainting and severe
 * breathlessness share one card, so their relative order only decides which id is recorded.
 */
export const textSignPrecedence = ['selfHarm', 'chestPain', 'fainting', 'severeBreathlessness', 'disorderedEating', 'medicalQuestion'] as const satisfies readonly TextWarningSignId[];

export type MatchResult = { status: 'none' } | { status: 'matched'; primary: TextWarningSignId; all: readonly TextWarningSignId[] };

// ASCII and spacing accents, then the typographic apostrophes.
const apostrophes = /['`\u00b4\u2018\u2019\u201b\u02bc\u2032]/g;

/** Apostrophes vanish ("can't" and "cant" are one token); every other non-alphanumeric run is one space. */
export function normalizeText(text: string): string {
  // Before NFKC, which splits U+00B4 into a space and an accent, and after it, for full-width apostrophes.
  return text.replace(apostrophes, '').normalize('NFKC').replace(apostrophes, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Expands `(a|b|)` groups, nested ones included. Lists are explicit, so this never infers a form. */
export function expandPattern(pattern: string): string[] {
  const open = pattern.indexOf('(');
  if (open < 0) return [pattern];
  const options: string[] = [];
  let depth = 0, from = open + 1, close = open;
  for (; close < pattern.length; close++) {
    const char = pattern[close];
    if (char === '(') depth++;
    else if (char === '|' && depth === 1) { options.push(pattern.slice(from, close)); from = close + 1; }
    else if (char === ')' && --depth === 0) break;
  }
  options.push(pattern.slice(from, close));
  const rests = expandPattern(pattern.slice(close + 1));
  return options.flatMap((option) => expandPattern(option)).flatMap((option) => rests.map((rest) => pattern.slice(0, open) + option + rest));
}

/** A tree of tokens, so the cost per token of text doesn't grow with the number of phrases (UX-14). */
interface TokenNode { next: Map<string, TokenNode>; signs: TextWarningSignId[] }
const createNode = (): TokenNode => ({ next: new Map(), signs: [] });
const root = createNode();
for (const sign of textSignPrecedence) {
  for (const phrase of phrasePatterns[sign].flatMap((pattern) => expandPattern(pattern))) {
    let node = root;
    for (const token of phrase.split(' ')) {
      const next = node.next.get(token) ?? createNode();
      node.next.set(token, next);
      node = next;
    }
    node.signs.push(sign);
  }
}

/** Pure and synchronous. It never logs, stores or returns the text or the phrase that matched. */
export function matchWarningSigns(text: string): MatchResult {
  const tokens = normalizeText(text).split(' ');
  const found = new Set<TextWarningSignId>();
  for (let start = 0; start < tokens.length; start++) {
    let node = root.next.get(tokens[start]);
    for (let at = start + 1; node; at++) {
      for (const sign of node.signs) found.add(sign);
      node = at < tokens.length ? node.next.get(tokens[at]) : undefined;
    }
  }
  const all = textSignPrecedence.filter((sign) => found.has(sign));
  return all.length ? { status: 'matched', primary: all[0], all } : { status: 'none' };
}
