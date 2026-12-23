import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { SetEntryForm } from '@/features/workouts';
import { ActionButton } from '@/components/atoms/ActionButton';
import { ChoiceTile } from '@/components/atoms/ChoiceTile';
import { ChoiceGroup } from '@/components/molecules/ChoiceGroup';
import { formatQuantity } from '@/components/molecules/quantity';
import { Stepper } from '@/components/molecules/Stepper';
import type { DockTile } from '@/components/molecules/TileDock';

type SetType = SetEntryForm['type'];
type Field = 'load' | 'reps';
export interface SetEntryValues { loadKg: number | null; reps: number; type: SetType }

const typeOptions = [{ value: 'working', label: 'Working' }, { value: 'warmup', label: 'Warmup' }] as const;
const fieldCopy = {
  load: { label: 'Weight in kilograms', keyboardType: 'decimal-pad', error: 'Enter a weight of 0 kg or more.' },
  reps: { label: 'Number of reps', keyboardType: 'number-pad', error: 'Enter a whole number of reps, 1 or more.' },
} as const;

function parseEntry(field: Field, text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(value)) return null;
  if (field === 'load') return value >= 0 && value <= 1000 ? Math.round(value * 100) / 100 : null;
  return Number.isInteger(value) && value >= 1 && value <= 999 ? value : null;
}

/**
 * Weight and reps for one set, in the dock: a new set ("Something else", a warmup, a first weight) or a
 * committed one being changed (S4). Changes are collected here and committed once, so a burst of taps is one
 * edit (TRN-9). Tapping a value swaps the form for just that field above the numeric keypad, so it always fits.
 * Delete is one tap; the undo toast is the safety net (UX-12). Remount with a `key` per set.
 */
export function SetEntry<T extends DockTile>({ form, tiles, busy = false, onSave, onDelete, onTile }: {
  form: SetEntryForm;
  /** Ways out other than logging, e.g. Back or a warmup. */
  tiles: readonly T[];
  busy?: boolean;
  onSave: (values: SetEntryValues) => void;
  onDelete: () => void;
  onTile: (tile: T) => void;
}) {
  const [loadKg, setLoadKg] = useState(form.loadKg);
  const [reps, setReps] = useState(form.reps);
  const [type, setType] = useState<SetType>(form.type);
  const [typing, setTyping] = useState<{ field: Field; text: string; error: boolean } | null>(null);
  const saved = form.setId !== null;
  const needsLoad = !form.bodyweight && loadKg === null;

  const startTyping = (field: Field) => {
    const value = field === 'load' ? loadKg : reps;
    setTyping({ field, text: value === null ? '' : formatQuantity(value), error: false });
  };
  const applyTyping = () => {
    if (!typing) return;
    const parsed = parseEntry(typing.field, typing.text);
    if (parsed === null) { setTyping({ ...typing, error: true }); return; }
    if (typing.field === 'load') setLoadKg(parsed); else setReps(parsed);
    setTyping(null);
  };

  if (typing) {
    const copy = fieldCopy[typing.field];
    return (
      <ScrollView keyboardShouldPersistTaps="handled" className="shrink grow-0" contentContainerClassName="gap-2">
        <Text className="text-base text-muted">{copy.label}</Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <TextInput accessibilityLabel={copy.label} autoFocus keyboardType={copy.keyboardType} value={typing.text} selectTextOnFocus
            onChangeText={(text) => setTyping({ field: typing.field, text, error: false })} onSubmitEditing={applyTyping} returnKeyType="done"
            className="min-h-14 min-w-[45%] flex-1 rounded-sm border border-line bg-surface-2 px-4 py-3 text-xl text-text" />
          <Pressable accessibilityRole="button" accessibilityLabel={typing.field === 'load' ? 'Use this weight' : 'Use these reps'} onPress={applyTyping}
            className="min-h-14 min-w-[56px] items-center justify-center rounded-md bg-accent px-5 active:opacity-70">
            <Text className="text-lg font-semibold text-accent-ink">Done</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel typing" onPress={() => setTyping(null)}
            className="min-h-14 min-w-[56px] items-center justify-center px-2 active:opacity-70">
            <Text className="text-lg text-info">Cancel</Text>
          </Pressable>
        </View>
        {typing.error && <Text accessibilityRole="alert" className="text-base text-danger">{copy.error}</Text>}
      </ScrollView>
    );
  }

  return (
    <View className="shrink gap-3">
      {/* Everything but the button scrolls, so large text never pushes it off the screen. */}
      <ScrollView keyboardShouldPersistTaps="handled" className="shrink grow-0" contentContainerClassName="gap-3">
        <Text accessibilityRole="header" className="text-lg font-semibold text-text">{form.title}</Text>
        {!form.bodyweight && (
          <Stepper label="Weight" unit="kg" value={loadKg ?? 0} step={form.incrementKg} min={0} disabled={busy}
            onChange={setLoadKg} onDirectEntry={() => startTyping('load')} />
        )}
        <Stepper label="Reps" unit="reps" value={reps} step={1} min={1} disabled={busy} onChange={setReps} onDirectEntry={() => startTyping('reps')} />
        {saved && <ChoiceGroup label="Set type" options={typeOptions} value={type} horizontal onChange={setType} />}
        <View className="flex-row flex-wrap gap-2">
          {tiles.map((tile) => (
            <ChoiceTile key={tile.key} testID={`tile-${tile.key}`} label={tile.label} detail={tile.detail}
              accessibilityLabel={tile.accessibilityLabel} disabled={busy} onPress={() => onTile(tile)} />
          ))}
        </View>
        {saved && <ActionButton label="Delete set" variant="destructive" disabled={busy} onPress={onDelete} />}
        {needsLoad && <Text className="text-base text-muted">Set a weight first</Text>}
      </ScrollView>
      <ActionButton testID="primary-tile" pinned label={busy ? 'Saving…' : saved ? 'Save changes' : 'Log set'} disabled={busy || needsLoad}
        onPress={() => onSave({ loadKg: form.bodyweight ? null : loadKg, reps, type })} />
    </View>
  );
}
