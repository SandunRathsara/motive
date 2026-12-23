import type { ConsentKind } from '../consent.schemas';

export const consentKeys = {
  all: ['consent'] as const,
  status: (kind: ConsentKind) => ['consent', 'status', kind] as const,
};
