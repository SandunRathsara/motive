import { useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from 'react-native';

const NEAR_END = 48;
interface Metrics { offset: number; viewport: number; content: number }
const isAtEnd = ({ offset, viewport, content }: Metrics) => content - viewport - offset <= NEAR_END;

/**
 * Keeps a chat's ScrollView on its newest item, but only while the reader is already there: when they have
 * scrolled up, nothing moves and `away` turns true so the owner can offer a way back. Never animated, which
 * also satisfies Reduce Motion (docs/REQUIREMENT.md §4).
 */
export function useFollowEnd() {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const metrics = useRef<Metrics>({ offset: 0, viewport: 0, content: 0 });
  const held = useRef(false);
  const [away, setAway] = useState(false);

  const jumpToEnd = () => {
    scrollRef.current?.scrollToEnd({ animated: false });
    // The scroll event arrives later; a second resize before it must still count as "at the end".
    const { viewport, content } = metrics.current;
    metrics.current.offset = Math.max(0, content - viewport);
    setAway(false);
  };
  const resize = (change: Partial<Metrics>) => {
    const follow = isAtEnd(metrics.current) && !held.current;
    held.current = false;
    Object.assign(metrics.current, change);
    if (follow) jumpToEnd(); else setAway(!isAtEnd(metrics.current));
  };

  return {
    scrollRef, away, jumpToEnd,
    /** Call before a change the reader made in place, such as expanding a section, so it stays under their finger. */
    hold: () => { held.current = true; },
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => resize({ viewport: nativeEvent.layout.height }),
    onContentSizeChange: (_width: number, height: number) => resize({ content: height }),
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      metrics.current.offset = nativeEvent.contentOffset.y;
      setAway(!isAtEnd(metrics.current));
    },
  };
}
