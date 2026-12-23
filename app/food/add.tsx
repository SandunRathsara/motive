import { useRouter } from 'expo-router';
import { FoodCaptureTemplate } from '@/components/templates/FoodCaptureTemplate';
import { useFoodCapture } from '@/features/food';

export default function AddFoodRoute() {
  const router = useRouter();
  const capture = useFoodCapture({
    // Replaces this screen, so Back from the meal returns to where the capture started.
    onSent: (id, askConsent) => router.replace({ pathname: '/food/[kind]/[id]', params: { kind: 'draft', id, ...(askConsent ? { ask: '1' } : {}) } }),
    onDiscarded: () => { if (router.canGoBack()) router.back(); else router.replace('/fuel'); },
  });
  return <FoodCaptureTemplate model={capture.model} actions={capture.actions} />;
}
