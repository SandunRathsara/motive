import { Text, View } from 'react-native';
import type { OnboardingViewModel } from '@/features/onboarding';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { ChoiceGroup } from '@/components/molecules/ChoiceGroup';
import { NumberField } from '@/components/molecules/NumberField';

export function OnboardingAboutYou({ model }: { model: OnboardingViewModel }) {
  return <View className="gap-4">
    <ChoiceGroup label="Sex for the starting estimate" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} value={model.sex} onChange={model.chooseSex} horizontal />
    <InlineNotice text={model.sexError} error />
    {model.fields.map((field) => <View key={field.key} className="gap-1">
      <NumberField label={field.label} value={field.value} error={field.error} integer={field.key === 'age'}
        onChange={(value) => model.setText(field.key, value)} onBlur={() => model.blur(field.key)} />
      {field.key === 'weightKg' && <View className="gap-2">
        {model.health.available ? <ActionButton label={model.health.busy ? 'Checking Apple Health…' : 'Use Apple Health'} disabled={model.health.busy} variant="secondary" onPress={model.health.request} />
          : <Text className="text-sm text-muted">Type your weight. Apple Health is optional.</Text>}
        {model.health.sourceText && <Text selectable className="text-sm text-muted">{model.health.sourceText}</Text>}
        <InlineNotice text={model.health.message} />
      </View>}
    </View>)}
    <ChoiceGroup label="Daily activity" options={model.activityOptions} value={model.activityLevel} onChange={model.chooseActivity} />
  </View>;
}
