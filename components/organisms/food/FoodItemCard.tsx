import { useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import type { FoodItemViewModel, FoodReviewActions } from '@/features/food/food.types';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { ChoiceChips } from '@/components/molecules/ChoiceChips';
import { SentenceField } from './SentenceField';

const portions = [[0.5, '½'], [0.75, '¾'], [1, '1'], [1.5, '1½'], [2, '2']] as const;

function parseAmount(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Remounted when the stored amount changes, so it always starts from what was accepted. */
function ExactAmount({ item, onSet }: { item: FoodItemViewModel; onSet: (amount: number | null) => void }) {
  const [text, setText] = useState(item.exactText);
  const [invalid, setInvalid] = useState(false);
  const label = `Exact amount in ${item.exactUnit}`;
  const apply = () => {
    const amount = parseAmount(text);
    if (amount === null) { setInvalid(true); return; }
    Keyboard.dismiss();
    onSet(amount);
  };
  return (
    <View className="gap-2">
      <Text className="text-base text-muted">{label}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <TextInput testID="food-exact-amount" accessibilityLabel={label} accessibilityHint={item.name} keyboardType="decimal-pad" value={text} selectTextOnFocus
          onChangeText={(next) => { setText(next); setInvalid(false); }} onSubmitEditing={apply} returnKeyType="done"
          className="min-h-14 min-w-[120px] flex-1 rounded-sm border border-line bg-surface-2 px-4 py-3 text-lg text-text" />
        <Pressable testID="food-exact-set" accessibilityRole="button" accessibilityLabel="Set amount" accessibilityHint={item.name} onPress={apply}
          className="min-h-14 min-w-[44px] items-center justify-center rounded-md border border-line bg-surface-2 px-4 active:opacity-70">
          <Text className="text-base font-semibold text-text">Set amount</Text>
        </Pressable>
      </View>
      <InlineNotice text={invalid ? `Enter an amount above 0 ${item.exactUnit}.` : null} error />
      {item.multiplier === null && <Pressable accessibilityRole="button" accessibilityLabel="Use the estimate instead" accessibilityHint={item.name}
        onPress={() => onSet(null)} className="min-h-[44px] min-w-[44px] justify-center self-start active:opacity-70">
        <Text className="text-base text-info">Use the estimate instead</Text>
      </Pressable>}
    </View>
  );
}

/** One recognized item on review (FOOD-3 to FOOD-6). Portion chips are always there; everything rarer is under Details. */
export function FoodItemCard({ item, sentenceBlockedText, actions }: {
  item: FoodItemViewModel;
  sentenceBlockedText: string | null;
  actions: FoodReviewActions;
}) {
  const [open, setOpen] = useState(false);
  const toggle = open ? 'Hide details' : 'Details';
  return (
    <View testID="food-item" className="gap-3 rounded-md bg-surface p-4">
      <View accessible accessibilityRole="text" accessibilityLabel={item.accessibilityLabel} className="flex-row flex-wrap justify-between gap-x-4 gap-y-1">
        <View className="min-w-[140px] flex-1 gap-1">
          <Text className="text-lg font-semibold text-text">{item.name}{item.preparation !== null && <Text className="font-normal text-muted">, {item.preparation}</Text>}</Text>
          <Text className="text-base text-text">{item.portionText}</Text>
          {item.amountText !== null && <Text className="text-base text-muted">{item.amountText}</Text>}
        </View>
        <View className="gap-1">
          <Text className="text-lg font-semibold text-text">{item.kcalText}</Text>
          <Text className="text-base text-muted">protein {item.proteinText}</Text>
        </View>
      </View>
      {item.checkReasons.length > 0 && <Text testID="food-check" className="self-start rounded-sm border border-caution px-2 py-1 text-base text-caution">
        {`Check: ${item.checkReasons.join(', ')}`}
      </Text>}
      {item.assumptions.map((assumption, index) => <Text key={`${index}-${assumption}`} className="text-base text-muted">{assumption}</Text>)}
      {item.busy && <Text accessibilityLiveRegion="polite" className="text-base text-muted">Looking this up again…</Text>}
      <InlineNotice text={item.errorText} error />
      <ChoiceChips<number> label={`Portion of ${item.name}`} value={item.multiplier} onChange={(multiplier) => actions.setMultiplier(item.id, multiplier)}
        options={portions.map(([value, label]) => ({ value, label, accessibilityLabel: `${label} portion of ${item.name}`, testID: `food-portion-${value}` }))} />
      <View className="flex-row flex-wrap justify-between gap-x-3">
        <Pressable testID="food-item-details" accessibilityRole="button" accessibilityLabel={`${toggle} for ${item.name}`} accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)} className="min-h-[44px] min-w-[44px] justify-center pr-4 active:opacity-70">
          <Text className="text-base text-info">{toggle}</Text>
        </Pressable>
        {item.removable && <Pressable testID="food-item-remove" accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}
          onPress={() => actions.removeItem(item.id)} className="min-h-[44px] min-w-[44px] items-end justify-center pl-4 active:opacity-70">
          <Text className="text-base text-danger">Remove</Text>
        </Pressable>}
      </View>
      {open && <View className="gap-4 border-t border-line-soft pt-4">
        <Text className="text-base text-text">Carbs {item.carbsText} · Fat {item.fatText}</Text>
        {item.recipeLines !== null && <View className="gap-1">
          <Text className="text-base font-semibold text-text">Typical recipe</Text>
          {item.recipeLines.map((line, index) => <Text key={`${index}-${line}`} className="text-base text-muted">{line}</Text>)}
        </View>}
        {item.exactAvailable && <ExactAmount key={`${item.exactUnit}-${item.exactText}`} item={item} onSet={(amount) => actions.setExactAmount(item.id, amount)} />}
        {item.alternatives.length > 0 && <View className="gap-2">
          <Text className="text-base font-semibold text-text">Pick another match</Text>
          {item.alternatives.map((alternative) => <Pressable key={alternative.index} testID={`food-alternative-${alternative.index}`} accessibilityRole="button"
            accessibilityLabel={`Use ${alternative.name}`} accessibilityValue={{ text: alternative.detail }} accessibilityHint={`Replaces ${item.name}`}
            onPress={() => actions.swapItem(item.id, alternative.index, alternative.name)}
            className="min-h-14 min-w-[44px] justify-center gap-1 rounded-sm border border-line bg-surface-2 px-4 py-2 active:opacity-70">
            <Text className="text-base text-text">{alternative.name}</Text>
            <Text className="text-base text-muted">{alternative.detail}</Text>
          </Pressable>)}
        </View>}
        <SentenceField testID="food-clarify" label={`Not right? Say what “${item.name}” was`} sendLabel="Clarify" busy={item.busy}
          blockedText={sentenceBlockedText} onSubmit={(text) => actions.clarifyItem(item.id, text)} />
      </View>}
    </View>
  );
}
