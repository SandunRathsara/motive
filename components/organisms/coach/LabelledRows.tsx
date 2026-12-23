import { Text, View } from 'react-native';
import type { LabelledRow } from '@/features/coach';
import { ShowMoreList } from '@/components/molecules/ShowMoreList';

/** Label above value, so long values and 200% text never truncate. `limit` keeps long lists one tap away (UX-11). */
export function LabelledRows({ rows, limit }: { rows: readonly LabelledRow[]; limit?: number }) {
  return (
    <ShowMoreList limit={limit ?? rows.length} noun="rows">
      {rows.map((row, index) => (
        <View key={`${index}:${row.label}`} accessible className="gap-1">
          <Text className="text-base text-muted">{row.label}</Text>
          <Text className="text-lg text-text">{row.value}</Text>
          {row.note && <Text className="text-base text-muted">{row.note}</Text>}
        </View>
      ))}
    </ShowMoreList>
  );
}
