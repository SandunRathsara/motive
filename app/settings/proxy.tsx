import { AiProxyTemplate } from '@/components/templates/AiProxyTemplate';
import { useProxyEnrollment } from '@/features/ai-proxy';

export default function AiProxyRoute() {
  const model = useProxyEnrollment();
  return <AiProxyTemplate model={model} />;
}
