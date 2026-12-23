import { Children, type ReactNode } from 'react';
import { View } from 'react-native';

/** Places the quick-adds side by side at equal width (TODAY-5). */
export function QuickAddRow({ children }: { children: ReactNode }) {
  return <View className="flex-row gap-3">
    {Children.toArray(children).map((child, index) => <View key={index} className="flex-1">{child}</View>)}
  </View>;
}
