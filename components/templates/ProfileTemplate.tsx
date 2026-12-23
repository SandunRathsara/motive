import { useRef } from 'react';
import { Keyboard, KeyboardAvoidingView, ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';
import type { ProfileEditorViewModel } from '@/features/onboarding';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { ChoiceGroup } from '@/components/molecules/ChoiceGroup';
import { NumberField } from '@/components/molecules/NumberField';

/** Settings > Profile (ONB-5). */
export function ProfileTemplate({ model, onEditTarget, onDone }: { model: ProfileEditorViewModel; onEditTarget: () => void; onDone: () => void }) {
  const headerHeight = useHeaderHeight();
  const scroll = useRef<ScrollViewInstance>(null);
  return <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} className="flex-1 bg-bg">
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1">
      {/* The floor notice can be long at large text sizes, so it scrolls instead of filling the pinned bar. */}
      <ScrollView ref={scroll} onContentSizeChange={() => { if (model.floorNotice) scroll.current?.scrollToEnd({ animated: false }); }}
        className="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerClassName="gap-6 p-6">
        {model.status === 'loading' ? <Text accessibilityLiveRegion="polite" className="text-lg text-muted">Loading your profile…</Text>
          : model.status === 'error' ? <View className="gap-4">
            <Text accessibilityRole="alert" className="text-lg text-muted">Couldn’t read your profile. Your record hasn’t been changed.</Text>
            <ActionButton label="Try again" variant="secondary" onPress={model.retry} />
          </View> : <>
            <Text className="text-base text-muted">Your sex, age and height set your BMR and your floor. Saving here doesn’t change your kcal target or protein floor.</Text>
            <ChoiceGroup label="Sex" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} value={model.sex} onChange={model.chooseSex} horizontal />
            <View className="gap-1">
              <NumberField label="Age (years)" value={model.age.value} error={model.age.error} integer disabled={model.busy}
                onChange={(value) => model.setText('age', value)} onBlur={() => model.blur('age')} />
              <Text className="text-sm text-muted">{model.age.hint}</Text>
            </View>
            <NumberField label="Height (cm)" value={model.height.value} error={model.height.error} disabled={model.busy}
              onChange={(value) => model.setText('heightCm', value)} onBlur={() => model.blur('heightCm')} />
            <View className="gap-2">
              <ChoiceGroup label="Daily activity" options={model.activityOptions} value={model.activityLevel} onChange={model.chooseActivity} />
              <Text className="text-sm text-muted">Your starting estimate used the activity you chose at setup and isn’t recalculated.</Text>
            </View>
            <Text className="text-sm text-muted">{model.weightText}</Text>
            {model.floorNotice && <View className="gap-3">
              <InlineNotice text={model.floorNotice.text} />
              {model.floorNotice.canEditTarget && <ActionButton label="Edit kcal target" variant="secondary" onPress={onEditTarget} />}
            </View>}
          </>}
      </ScrollView>
      {model.status === 'ready' && <View className="gap-3 border-t border-line-soft p-6">
        <InlineNotice text={model.errorText} error />
        <InlineNotice text={model.saved ? 'Saved.' : undefined} />
        <ActionButton label={model.saved ? 'Done' : model.busy ? 'Saving…' : 'Save'} disabled={model.busy}
          onPress={() => { Keyboard.dismiss(); if (model.saved) onDone(); else void model.save(); }} />
      </View>}
    </SafeAreaView>
  </KeyboardAvoidingView>;
}
