import { ScrollView, View } from 'react-native';
import { ChoiceTile } from '@/components/atoms/ChoiceTile';

export interface DockTile { key: string; label: string; detail: string | null; accessibilityLabel: string }

/**
 * The answers to one question. The primary tile is pinned last, nearest the thumb, so it never moves when the
 * number of other tiles changes; those scroll above it when large text needs more room than the dock has.
 */
export function TileDock<T extends DockTile>({ primary, tiles, disabled = false, onPress }: {
  primary: T | null;
  tiles: readonly T[];
  disabled?: boolean;
  onPress: (tile: T) => void;
}) {
  return (
    <View className="shrink gap-3">
      {tiles.length > 0 && (
        <ScrollView keyboardShouldPersistTaps="handled" className="shrink grow-0" contentContainerClassName="flex-row flex-wrap gap-2">
          {tiles.map((tile) => (
            <ChoiceTile key={tile.key} testID={`tile-${tile.key}`} label={tile.label} detail={tile.detail}
              accessibilityLabel={tile.accessibilityLabel} disabled={disabled} onPress={() => onPress(tile)} />
          ))}
        </ScrollView>
      )}
      {primary && (
        <ChoiceTile testID="primary-tile" primary label={primary.label} detail={primary.detail}
          accessibilityLabel={primary.accessibilityLabel} disabled={disabled} onPress={() => onPress(primary)} />
      )}
    </View>
  );
}
