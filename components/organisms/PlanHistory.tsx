import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { PlanChangeActions, PlanScreenContent, PlanVersionRowViewModel } from '@/features/plan';
import { ActionButton } from '@/components/atoms/ActionButton';
import { InlineNotice } from '@/components/atoms/InlineNotice';
import { SettingsRow } from '@/components/molecules/SettingsRow';
import { ShowMoreList } from '@/components/molecules/ShowMoreList';
import { VersionDiff } from '@/components/molecules/VersionDiff';

function VersionRow({ version, busy, failure, onOpenChange, onRevert }: {
  version: PlanVersionRowViewModel;
  busy: boolean;
  failure: PlanChangeActions['failure'];
  onOpenChange: (number: number) => void;
  onRevert: (number: number) => void;
}) {
  const { changeNumber, revertNumber } = version;
  return (
    <View testID={`plan-version-${version.number}`} className="gap-3 rounded-md bg-surface p-4">
      <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
        <Text accessibilityRole="header" className="text-lg font-semibold text-text">{version.label}</Text>
        <Text className="text-base text-muted">{version.dateText}</Text>
      </View>
      <Text className="text-base text-muted">{version.sourceText}</Text>
      <VersionDiff lines={version.diffLines} />
      {changeNumber !== null && <Pressable accessibilityRole="button" accessibilityLabel={`Why Plan Change #${changeNumber}?`}
        accessibilityHint="Opens its explanation and evidence" onPress={() => onOpenChange(changeNumber)}
        className="min-h-12 min-w-[44px] justify-center self-start active:opacity-70">
        <Text className="text-lg text-accent">Why?</Text>
      </Pressable>}
      <InlineNotice text={failure && failure.number === changeNumber ? failure.text : undefined} error />
      {revertNumber !== null && <ActionButton testID={`revert-${revertNumber}`} label="Revert" accessibilityLabel={`Revert Plan Change #${revertNumber}`}
        variant="secondary" disabled={busy} onPress={() => onRevert(revertNumber)} />}
    </View>
  );
}

/** PLAN-11: every Plan Version newest first, then the proposals that never took effect, collapsed and labelled. */
export function PlanHistory({ versions, notApplied, busy, failure, onOpenChange, onRevert }: Pick<PlanScreenContent, 'versions' | 'notApplied'> & {
  busy: boolean;
  failure: PlanChangeActions['failure'];
  onOpenChange: (number: number) => void;
  onRevert: (number: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = `Not applied (${notApplied.length})`;
  return (
    <View className="gap-6">
      <View className="gap-3">
        <Text accessibilityRole="header" className="text-xl font-semibold text-text">History</Text>
        <ShowMoreList limit={10} noun="versions">
          {versions.map((version) => <VersionRow key={version.number} version={version} busy={busy} failure={failure} onOpenChange={onOpenChange} onRevert={onRevert} />)}
        </ShowMoreList>
      </View>
      {notApplied.length > 0 && <View className="gap-3">
        <Pressable testID="plan-not-applied" accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)} className="min-h-14 min-w-[44px] flex-row items-center justify-between rounded-md bg-surface px-4 py-3 active:opacity-70">
          <Text className="text-lg text-text">{label}</Text>
          <Text className="text-base text-accent">{expanded ? 'Hide' : 'Show'}</Text>
        </Pressable>
        {expanded && notApplied.map((change) => <SettingsRow key={change.number} label={change.title} detail={change.stateText}
          accessibilityHint="Opens its explanation and evidence" navigation onPress={() => onOpenChange(change.number)} />)}
      </View>}
    </View>
  );
}
