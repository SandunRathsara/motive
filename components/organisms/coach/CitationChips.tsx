import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Citation, CitationChipViewModel } from '@/features/coach';

const visible = 3;

/** At most three sources, then "+N" (UX-11). A deleted source stays listed as no longer available. */
export function CitationChips({ citations, onOpen }: { citations: readonly CitationChipViewModel[]; onOpen: (citation: Citation) => void }) {
  const [expanded, setExpanded] = useState(false);
  const hidden = citations.length - visible;
  if (citations.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-2">
      {(expanded ? citations : citations.slice(0, visible)).map(({ key, label, available, citation }) => (
        <Pressable key={key} accessibilityRole="button" accessibilityLabel={available ? `Source: ${label}` : `Source: ${label}, no longer available`}
          accessibilityState={{ disabled: !available }} disabled={!available} onPress={() => onOpen(citation)}
          className="min-h-12 min-w-[44px] justify-center rounded-md border border-line bg-surface-2 px-3 py-2 active:opacity-70">
          <Text className={`text-base ${available ? 'text-text' : 'text-muted'}`}>{available ? label : `${label} · no longer available`}</Text>
        </Pressable>
      ))}
      {hidden > 0 && !expanded && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Show ${hidden} more ${hidden === 1 ? 'source' : 'sources'}`} onPress={() => setExpanded(true)}
          className="min-h-12 min-w-[44px] items-center justify-center rounded-md border border-line bg-surface-2 px-3 py-2 active:opacity-70">
          <Text className="text-base text-accent">{`+${hidden}`}</Text>
        </Pressable>
      )}
    </View>
  );
}
