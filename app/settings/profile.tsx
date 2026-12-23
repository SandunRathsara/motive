import { useRouter } from 'expo-router';
import { ProfileTemplate } from '@/components/templates/ProfileTemplate';
import { useProfileEditor } from '@/features/onboarding';

export default function ProfileRoute() {
  const router = useRouter();
  const model = useProfileEditor();
  return <ProfileTemplate model={model} onDone={() => router.back()}
    onEditTarget={() => router.push({ pathname: '/settings/target', params: { field: 'kcal' } })} />;
}
