import type { Citation } from './coach.schemas';

export type CitationHref =
  | { pathname: '/session/[id]/summary'; params: { id: string } }
  | { pathname: '/coach/source'; params: { kind: string; id: string; day?: string } };

/** Where a chip goes. A session opens its own summary; everything else opens the cited values as recorded. */
export function citationHref(citation: Pick<Citation, 'kind' | 'id' | 'day'>): CitationHref {
  return citation.kind === 'session' ? { pathname: '/session/[id]/summary', params: { id: citation.id } }
    : { pathname: '/coach/source', params: { kind: citation.kind, id: citation.id, ...(citation.day ? { day: citation.day } : {}) } };
}
