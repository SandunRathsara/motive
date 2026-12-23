import { useState } from 'react';
import type { SafetyGalleryItem } from '../safety.types';
import { verificationTools } from '../services/load-verification-tools';

/** Every Escalation Card variant, for the §10b check. Null in owner builds. */
export function useSafetyGallery(): readonly SafetyGalleryItem[] | null {
  const [items] = useState(() => verificationTools?.safetyGalleryItems() ?? null);
  return items;
}
