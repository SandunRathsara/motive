import type { TextWarningSignId } from '@/lib/contracts/warning-signs';
import { idiomPatterns, phrasePatterns } from './safety.phrases';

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
interface TokenNode { next: Map<string, TokenNode>; signs: TextWarningSignId[]; idiom: boolean }
const createNode = (): TokenNode => ({ next: new Map(), signs: [], idiom: false });
const root = createNode();
function lastNode(phrase: string): TokenNode {
  let node = root;
  for (const token of phrase.split(' ')) {
    const next = node.next.get(token) ?? createNode();
    node.next.set(token, next);
    node = next;
  }
  return node;
}
for (const sign of textSignPrecedence) {
  for (const phrase of phrasePatterns[sign].flatMap((pattern) => expandPattern(pattern))) lastNode(phrase).signs.push(sign);
}
for (const phrase of idiomPatterns.flatMap((pattern) => expandPattern(pattern))) lastNode(phrase).idiom = true;

/** Visits every node reached from every token; `end` is the index after the node's own token. */
function walk(tokens: readonly string[], visit: (node: TokenNode, start: number, end: number) => void): void {
  for (let start = 0; start < tokens.length; start++) {
    let node = root.next.get(tokens[start]);
    for (let end = start + 1; node; end++) {
      visit(node, start, end);
      node = end < tokens.length ? node.next.get(tokens[end]) : undefined;
    }
  }
}

/** Pure and synchronous. It never logs, stores or returns the text or the phrase that matched. */
export function matchWarningSigns(text: string): MatchResult {
  const tokens = normalizeText(text).split(' ');
  // Idioms are blanked first: no phrase holds an empty token, so none can match inside or across one.
  walk(tokens, (node, start, end) => { if (node.idiom) tokens.fill('', start, end); });
  const found = new Set<TextWarningSignId>();
  walk(tokens, (node) => { for (const sign of node.signs) found.add(sign); });
  const all = textSignPrecedence.filter((sign) => found.has(sign));
  return all.length ? { status: 'matched', primary: all[0], all } : { status: 'none' };
}
