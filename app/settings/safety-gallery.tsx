import { Redirect } from 'expo-router';
import { SafetyGalleryTemplate } from '@/components/templates/SafetyGalleryTemplate';
import { useEscalationCall, useSafetyGallery } from '@/features/safety';

export default function SafetyGalleryRoute() {
  const items = useSafetyGallery();
  const { call, errorText } = useEscalationCall();
  if (!items) return <Redirect href="/settings" />;
  return <SafetyGalleryTemplate items={items} errorText={errorText} onAction={(action) => {
    if (action === 'callEmergency') void call('emergency');
    if (action === 'callCrisis') void call('crisis');
  }} />;
}
