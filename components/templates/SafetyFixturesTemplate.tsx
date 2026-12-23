import { ScrollView, Text, View } from 'react-native';
import type { SafetyFixtureReport } from '@/features/safety';

/** Verification build only: the on-device run of the phrase-matcher acceptance set (§10b). */
export function SafetyFixturesTemplate({ report }: { report: SafetyFixtureReport }) {
  return (
    <ScrollView className="flex-1 bg-bg" contentInsetAdjustmentBehavior="automatic" contentContainerClassName="gap-6 p-6 pb-10">
      <View className="gap-2">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">{report.passed ? 'All checks passed' : 'Some checks failed'}</Text>
        <Text selectable className="text-lg text-text">{report.fixtureSummary}</Text>
        {report.regionSummary && <Text selectable className="text-lg text-muted">{report.regionSummary}</Text>}
        {report.regionProblems.map((problem) => <Text key={problem} selectable className="text-lg text-danger">{problem}</Text>)}
      </View>
      {report.failures.map(({ text, expected, actual }) => <View key={text} className="gap-1 rounded-md bg-surface p-4">
        <Text selectable className="text-lg text-text">{text}</Text>
        <Text selectable className="text-base text-muted">Expected: {expected}</Text>
        <Text selectable className="text-base text-danger">Got: {actual}</Text>
      </View>)}
    </ScrollView>
  );
}
