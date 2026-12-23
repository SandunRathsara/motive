import type { RecognitionService } from '@/lib/contracts/ai-proxy';

const original = process.env.EXPO_PUBLIC_APP_VARIANT;
let mockWorkerUrl: string | undefined;
const mockLive: RecognitionService = { recognize: jest.fn() };
jest.mock('@/lib/build', () => ({ get workerUrl() { return mockWorkerUrl; } }));
jest.mock('@/features/ai-proxy', () => ({ createRecognitionService: () => mockLive }));
afterEach(() => {
  if (original === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
  else process.env.EXPO_PUBLIC_APP_VARIANT = original;
  jest.resetModules();
});

function load(variant: string, workerUrl?: string): RecognitionService {
  process.env.EXPO_PUBLIC_APP_VARIANT = variant;
  mockWorkerUrl = workerUrl;
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the variant is read when the module loads
  return (require('./recognition') as typeof import('./recognition')).recognition;
}

test('fixtures answer only in a verification build without a Worker URL', () => {
  expect(load('owner')).toBe(mockLive);
  expect(load('owner', 'https://worker.example')).toBe(mockLive);
  expect(load('verification', 'https://worker.example')).toBe(mockLive);
  expect(load('verification')).not.toBe(mockLive);
});
