import { SafeAreaView } from 'react-native-safe-area-context';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { AiLabel } from '@/components/organisms/coach/AiLabel';
import { CoachConversation, type CoachConversationProps } from '@/components/organisms/coach/CoachConversation';

/** A thread opened on its own screen: a Plan Change's (live), or an earlier one (read-only, COACH-5). */
export function CoachThreadTemplate({ onOpenContext, ...conversation }: Omit<CoachConversationProps, 'overview'> & {
  readOnly: boolean;
  onOpenContext: () => void;
}) {
  const headerHeight = useHeaderHeight();
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} className="flex-1 bg-bg">
      <CoachConversation {...conversation} keyboardOffset={headerHeight} header={<AiLabel onPress={onOpenContext} />} />
    </SafeAreaView>
  );
}
