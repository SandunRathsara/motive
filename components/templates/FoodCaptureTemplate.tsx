import { useState } from 'react';
import { Image, KeyboardAvoidingView, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';
import type { FoodCaptureActions, FoodCaptureViewModel } from '@/features/food/food.types';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { foodTextLimit } from '@/components/organisms/food/SentenceField';

/** The one text of a capture: a sentence that is the meal, or an optional caption for a photo already in the record. */
function TextStep({ model, actions }: { model: FoodCaptureViewModel; actions: FoodCaptureActions }) {
  const [text, setText] = useState('');
  const describe = model.step === 'describe';
  const label = describe ? 'What did you eat?' : 'Caption (optional)';
  const canSend = !model.busy && (!describe || text.trim() !== '');
  const send = () => { if (canSend) actions.submit(text.trim()); };
  return <>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 p-6">
      <Text accessibilityRole="header" className="text-2xl font-semibold text-text">{describe ? 'Describe your meal' : 'Your photo'}</Text>
      {!describe && model.photoUri !== null && <Image accessible accessibilityRole="image" accessibilityLabel="Photo of your meal"
        source={{ uri: model.photoUri }} resizeMode="cover" className="h-48 w-full rounded-md bg-surface" />}
      <View className="gap-2">
        <Text className="text-base text-muted">{label}</Text>
        <TextInput testID="food-text" accessibilityLabel={label} accessibilityState={{ disabled: model.busy }} editable={!model.busy}
          autoFocus={describe} multiline={describe} value={text} onChangeText={setText} maxLength={foodTextLimit}
          returnKeyType={describe ? 'default' : 'send'} onSubmitEditing={describe ? undefined : send}
          className={`rounded-sm border border-line bg-surface px-4 py-3 text-lg text-text ${describe ? 'min-h-28' : 'min-h-14'}`} />
        <Text className="text-base text-muted">Use the keyboard’s mic to dictate.</Text>
      </View>
    </ScrollView>
    <View className="gap-2 border-t border-line-soft bg-bg px-6 py-4">
      <InlineNotice text={model.errorText} error />
      <ActionButton testID="food-send" label={model.busy ? 'Saving…' : 'Send'} disabled={!canSend} onPress={send} />
      {describe
        ? <ActionButton testID="food-back" label="Use a photo instead" variant="secondary" disabled={model.busy} onPress={actions.backToChoose} />
        : <ActionButton testID="food-discard" label="Discard" variant="destructive" disabled={model.busy} onPress={actions.discard} />}
    </View>
  </>;
}

/** S8 add food: one photo or one sentence (FOOD-1). Every choice sits in the bottom bar, in thumb reach (UX-8). */
export function FoodCaptureTemplate({ model, actions }: { model: FoodCaptureViewModel; actions: FoodCaptureActions }) {
  const headerHeight = useHeaderHeight();
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} className="flex-1 bg-bg">
      <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1">
        {model.step === 'choose' ? <>
          <ScrollView contentContainerClassName="gap-3 p-6">
            <Text accessibilityRole="header" className="text-2xl font-semibold text-text">Add food</Text>
            <Text className="text-lg text-muted">One photo or one sentence is enough. You can check everything before it counts.</Text>
          </ScrollView>
          <View className="gap-3 border-t border-line-soft bg-bg px-6 py-4">
            <InlineNotice text={model.errorText} error />
            <ActionButton testID="food-photo" label="Take photo" disabled={model.busy} onPress={actions.takePhoto} />
            <ActionButton testID="food-library" label="Choose from library" variant="secondary" disabled={model.busy} onPress={actions.choosePhoto} />
            <ActionButton testID="food-describe" label="Describe" variant="secondary" disabled={model.busy} onPress={actions.startDescribe} />
          </View>
        </> : <TextStep key={model.step} model={model} actions={actions} />}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
