import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import { clock } from '@/components/molecules/clock';
import { useRemainingSeconds } from '@/components/molecules/useRemainingSeconds';

const SEGMENTS = 10;
// Pinned text stops growing here, as in the tab bar.
const maxFontSizeMultiplier = 1.5;

function spokenRemaining(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts = [
    minutes > 0 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : null,
    rest > 0 || minutes === 0 ? `${rest} ${rest === 1 ? 'second' : 'seconds'}` : null,
  ];
  return `${parts.filter(Boolean).join(' ')} remaining`;
}

/**
 * Non-blocking rest bar. Remaining time always derives from the wall-clock deadline, so time spent
 * suspended is counted. Nothing animates: progress is stepped segments and a text countdown, which
 * satisfies Reduce Motion (docs/REQUIREMENT.md §4) without a motion branch. It is pinned, so its text is capped and
 * long-press shows a button larger; while resting, the thread's rest line has both buttons at full text size.
 */
export function RestBar({ deadlineMs, durationSeconds, now, onAddThirty, onSkip, onElapsed }: {
  deadlineMs: number;
  /** Length of the current rest, including any +30 s, used only to scale the segments. */
  durationSeconds: number;
  now: () => number;
  onAddThirty: () => void;
  onSkip: () => void;
  /** Called once per deadline when the countdown reaches zero. */
  onElapsed?: () => void;
}) {
  const remaining = useRemainingSeconds(deadlineMs, now);
  const elapsed = remaining === 0;
  const reported = useRef<number | null>(null);

  useEffect(() => {
    if (!elapsed || reported.current === deadlineMs) return;
    reported.current = deadlineMs;
    AccessibilityInfo.announceForAccessibility('Rest over');
    onElapsed?.();
  }, [elapsed, deadlineMs, onElapsed]);

  const filled = elapsed ? 0 : Math.ceil((remaining / Math.max(durationSeconds, remaining)) * SEGMENTS);
  return (
    <View className="gap-2 rounded-md border border-line bg-surface-2 px-4 py-3">
      <View className="flex-row flex-wrap items-center gap-3">
        <View accessible accessibilityRole="timer" accessibilityLabel="Rest"
          accessibilityValue={{ text: elapsed ? 'Rest over' : spokenRemaining(remaining) }} className="min-w-[45%] flex-1">
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className="text-base text-muted">Rest</Text>
          <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className="font-display text-2xl text-accent">{elapsed ? 'Rest over' : clock(remaining)}</Text>
        </View>
        {/* When they don't fit beside the countdown, the buttons wrap under it. */}
        <View className="max-w-full shrink flex-row flex-wrap gap-3">
          <Pressable accessibilityRole="button" accessibilityLabel="Add 30 seconds" onPress={onAddThirty}
            accessibilityShowsLargeContentViewer accessibilityLargeContentTitle="+30 s"
            className="min-h-14 min-w-[56px] items-center justify-center rounded-md border border-line bg-surface px-3 active:opacity-70">
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className="text-base text-text">+30 s</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={elapsed ? 'Dismiss rest' : 'Skip rest'} onPress={onSkip}
            accessibilityShowsLargeContentViewer accessibilityLargeContentTitle={elapsed ? 'Dismiss' : 'Skip'}
            className="min-h-14 min-w-[56px] items-center justify-center rounded-md bg-accent px-3 active:opacity-70">
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier} className="font-semibold text-base text-accent-ink">{elapsed ? 'Dismiss' : 'Skip'}</Text>
          </Pressable>
        </View>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-1 flex-row gap-1">
        {Array.from({ length: SEGMENTS }, (_, index) => index < filled ? (
          <View key={index} testID="rest-segment-filled" className="h-1 flex-1 rounded-full bg-accent" />
        ) : (
          <View key={index} className="h-1 flex-1 rounded-full bg-surface-3" />
        ))}
      </View>
    </View>
  );
}
