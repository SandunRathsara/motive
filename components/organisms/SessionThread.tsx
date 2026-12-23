import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, Text, View } from 'react-native';
import type { ChatAnswer, ChatLine, ThreadItem } from '@/features/workouts';
import { AnswerBubble } from '@/components/atoms/AnswerBubble';
import { JumpPill } from '@/components/atoms/JumpPill';
import { PromptBubble } from '@/components/atoms/PromptBubble';
import { RestLine } from '@/components/molecules/RestLine';
import { useFollowEnd } from '@/components/molecules/useFollowEnd';

type ExerciseItem = Extract<ThreadItem, { kind: 'exercise' }>;

/** One exercise's part of the conversation; once it is no longer in progress its name collapses it to one line. */
function ExerciseSection({ item, collapsed, onToggle, onOpenHistory, onAnswer }: {
  item: ExerciseItem;
  collapsed: boolean;
  onToggle: () => void;
  onOpenHistory?: (exerciseId: string) => void;
  onAnswer: (answer: ChatAnswer) => void;
}) {
  const line = (entry: ChatLine) => (entry.kind === 'prompt'
    ? <PromptBubble key={entry.key} text={entry.text} />
    : <AnswerBubble key={entry.key} text={entry.text} caption={`${entry.label} · ${entry.saved ? '✓ Saved' : 'Not saved'}`} failed={!entry.saved}
      accessibilityLabel={entry.accessibilityLabel} accessibilityHint={entry.saved ? 'Edits this set' : 'Changes this set before saving it'}
      onPress={() => onAnswer(entry.answer)} />);
  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center gap-x-3">
        {item.collapsedText === null ? (
          <Text accessibilityRole="header" className="min-w-[45%] flex-1 text-base font-semibold text-muted">{item.name} · {item.prescriptionText}</Text>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}, ${item.collapsedText}`} accessibilityState={{ expanded: !collapsed }}
            accessibilityHint={collapsed ? 'Shows the sets' : 'Hides the sets'} onPress={onToggle}
            className="min-h-14 min-w-[45%] flex-1 justify-center active:opacity-70">
            <Text className="text-base font-semibold text-muted">{collapsed ? '▸' : '▾'} {item.name}</Text>
            {collapsed && <Text className="text-base text-muted">{item.collapsedText}</Text>}
          </Pressable>
        )}
        {onOpenHistory && !collapsed && (
          <Pressable accessibilityRole="button" accessibilityLabel={`${item.name} history`} accessibilityHint="Opens every session with this exercise"
            onPress={() => onOpenHistory(item.exerciseId)} className="min-h-14 min-w-[56px] items-center justify-center active:opacity-70">
            <Text className="text-base text-info">History</Text>
          </Pressable>
        )}
      </View>
      {!collapsed && item.lines.map(line)}
    </View>
  );
}

/**
 * S3's conversation: each exercise's questions and answers, the current rest, and the question being asked
 * now. It stays on the newest item only while the reader is there, and announces each new question politely.
 */
export function SessionThread({ title, items, prompt, active, now, onAnswer, onAddThirty, onSkipRest, onOpenHistory, onDeleteSession }: {
  /** The Session Template's name, opening the thread. */
  title: string;
  items: readonly ThreadItem[];
  prompt: string;
  active: boolean;
  now: () => number;
  onAnswer: (answer: ChatAnswer) => void;
  onAddThirty: () => void;
  onSkipRest: () => void;
  onOpenHistory?: (exerciseId: string) => void;
  onDeleteSession: () => void;
}) {
  const { scrollRef, away, jumpToEnd, hold, onLayout, onContentSizeChange, onScroll } = useFollowEnd();
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});

  const announced = useRef(prompt);
  useEffect(() => {
    if (announced.current === prompt) return;
    announced.current = prompt;
    // Queued, so it follows "Set logged. Undo available." instead of cutting it off.
    AccessibilityInfo.announceForAccessibilityWithOptions(prompt, { queue: true });
  }, [prompt]);

  const render = (item: ThreadItem) => {
    switch (item.kind) {
      case 'prompt': return <PromptBubble key={item.key} testID="current-prompt" text={item.text} />;
      case 'rest': return (
        <RestLine key={item.key} text={item.text} overText={item.overText} deadlineMs={item.deadlineMs} now={now} onAddThirty={onAddThirty} onSkip={onSkipRest} />
      );
      case 'exercise': {
        const collapsed = item.collapsedText !== null && (toggled[item.key] ?? item.startsCollapsed);
        return (
          <ExerciseSection key={item.key} item={item} collapsed={collapsed} onOpenHistory={onOpenHistory} onAnswer={onAnswer}
            onToggle={() => { hold(); setToggled((current) => ({ ...current, [item.key]: !collapsed })); }} />
        );
      }
    }
  };

  return (
    <View className="flex-1">
      <ScrollView ref={scrollRef} testID="session-thread" keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
        onLayout={onLayout} onContentSizeChange={onContentSizeChange} onScroll={onScroll}
        className="flex-1" contentContainerClassName="gap-3 px-4 py-3">
        <View className="flex-row flex-wrap items-center gap-x-3">
          <Text className="min-w-[45%] flex-1 text-base text-muted">{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Delete session" onPress={onDeleteSession}
            className="min-h-14 min-w-[56px] items-center justify-center active:opacity-70">
            <Text className="text-base text-danger">Delete session</Text>
          </Pressable>
        </View>
        {items.map(render)}
      </ScrollView>
      {away && <JumpPill label={active ? 'Jump to current set' : 'Jump to the end'} onPress={jumpToEnd} />}
    </View>
  );
}
