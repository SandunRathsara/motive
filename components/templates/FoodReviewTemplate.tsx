import { Image, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { FoodReviewActions, FoodReviewContent, FoodReviewViewModel } from '@/features/food/food.types';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { AiLabel } from '@/components/organisms/coach/AiLabel';
import { FoodDraftText } from '@/components/organisms/food/FoodDraftText';
import { FoodFragments } from '@/components/organisms/food/FoodFragments';
import { FoodItemCard } from '@/components/organisms/food/FoodItemCard';
import { FoodProgressCard } from '@/components/organisms/food/FoodProgressCard';
import { EscalationCard } from '@/components/organisms/safety/EscalationCard';
import { MealTimeEditor } from '@/components/organisms/food/MealTimeEditor';
import { SentenceField } from '@/components/organisms/food/SentenceField';

function ReviewItems({ model, actions }: { model: FoodReviewContent; actions: FoodReviewActions }) {
  return <>
    {model.items.length === 0 && <Text className="text-lg text-muted">No items yet. Add what you ate in a sentence.</Text>}
    {model.items.map((item) => <FoodItemCard key={item.id} item={item} sentenceBlockedText={model.sentenceBlockedText} actions={actions} />)}
    <FoodFragments fragments={model.fragments} sentenceBlockedText={model.sentenceBlockedText} actions={actions} />
    <InlineNotice text={model.skippedText} />
    <SentenceField testID="food-add-item" label="Add something that’s missing" sendLabel="Add" busy={model.adding.busy} errorText={model.adding.errorText}
      blockedText={model.sentenceBlockedText} onSubmit={actions.addItem} />
    <Text testID="food-macros" className="text-base text-muted">Carbs {model.totals.carbsText} · Fat {model.totals.fatText}</Text>
    <MealTimeEditor meal={model.meal} actions={actions} />
  </>;
}

/**
 * S9: one screen for a draft in progress, its review, and a confirmed entry reopened (FOOD-5, FOOD-7, FOOD-9).
 * The bottom bar holds the one primary action. Discard and delete are one tap; the undo toast is the safety net (UX-12).
 */
export function FoodReviewTemplate({ model, actions, confirming, errorText, onConfirm, onDone, onDiscard, onDelete, onEnableRecognition, onAboutAi }: {
  model: FoodReviewViewModel;
  actions: FoodReviewActions;
  confirming: boolean;
  errorText: string | null;
  onConfirm: () => void;
  onDone: () => void;
  onDiscard: () => void;
  onDelete: () => void;
  onEnableRecognition: () => void;
  /** The AI label opens what food recognition sends (COACH-4). */
  onAboutAi: () => void;
}) {
  if (model.status !== 'ready') return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 gap-4 bg-bg p-6">
      {model.status === 'loading' ? <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading this meal…</Text>
        : model.status === 'missing' ? <Text accessibilityRole="alert" className="text-lg text-muted">This meal is no longer there. It was discarded or deleted.</Text> : <>
        <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read this meal. Your record hasn’t been changed.</Text>
        <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
      </>}
    </SafeAreaView>
  );
  const { progress, totals, confirm } = model;
  const describing = progress?.action === 'describe';
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 bg-bg">
      {/* Scrolls the focused field above the keyboard; the bottom bar waits under it until the text is sent. */}
      <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled"
        className="flex-1" contentContainerClassName="gap-4 px-4 py-4">
        {model.safetyCard && <EscalationCard model={model.safetyCard} onAction={actions.safetyAction} />}
        <Text accessibilityRole="header" className="text-2xl font-semibold text-text">{model.title}</Text>
        {!progress && <AiLabel hint="Opens what food recognition sends" onPress={onAboutAi} />}
        {progress && <FoodProgressCard progress={progress} onRetry={actions.retry} onEnableRecognition={onEnableRecognition} />}
        {describing && <SentenceField testID="food-describe-it" label="Describe it" sendLabel="Send" prominent onSubmit={actions.describe} />}
        {model.photoUri !== null && <Image accessible accessibilityRole="image" accessibilityLabel="Photo of your meal" source={{ uri: model.photoUri }}
          resizeMode="cover" className={`w-full rounded-md bg-surface ${progress ? 'h-48' : 'h-24'}`} />}
        <FoodDraftText content={model} onEdit={actions.editText} />
        {!progress && <ReviewItems model={model} actions={actions} />}
        {model.owner.kind === 'draft'
          ? <ActionButton testID="food-discard" label="Discard" variant="destructive" disabled={confirming} onPress={onDiscard} />
          : <ActionButton testID="food-delete" label="Delete entry" variant="destructive" onPress={onDelete} />}
      </ScrollView>
      <View className="gap-2 border-t border-line-soft bg-bg px-4 py-3">
        <InlineNotice text={errorText} error />
        {!progress && <Text testID="food-totals" className="text-lg text-text">
          {[totals.kcalText, `protein ${totals.proteinText}`, totals.unknownText].filter(Boolean).join(' · ')}
        </Text>}
        {confirm?.hint && <Text className="text-base text-muted">{confirm.hint}</Text>}
        {confirm
          ? <ActionButton testID="food-confirm" label={confirming ? 'Saving…' : confirm.label} disabled={confirming || !confirm.enabled} onPress={onConfirm} />
          : <ActionButton testID="food-done" label="Done" variant={describing ? 'secondary' : 'primary'} onPress={onDone} />}
      </View>
    </SafeAreaView>
  );
}
