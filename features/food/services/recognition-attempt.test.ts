import { ProxyError, type RecognitionResponse, type RecognitionService } from '@/lib/contracts/ai-proxy';
import { attemptRecognition } from './recognition-attempt';

const request = { mode: 'sentence', text: 'two eggs' } as const;
const response: RecognitionResponse = { outcome: 'nothingRecognized', items: [], unresolvedFragments: ['two eggs'] };

function attempt(recognize: RecognitionService['recognize']) {
  const controller = new AbortController();
  let expire = () => {};
  const cancel = jest.fn();
  const setTimer = jest.fn((work: () => void, _ms: number) => { expire = work; return cancel; });
  const result = attemptRecognition({ service: { recognize }, request, signal: controller.signal, setTimer });
  return { result, setTimer, cancel, abort: () => controller.abort(), expire: () => expire() };
}

test('returns a validated response and cancels its timer', async () => {
  const run = attempt(async () => response);
  expect(await run.result).toEqual({ kind: 'response', response });
  expect(run.setTimer).toHaveBeenCalledWith(expect.any(Function), 45_000);
  expect(run.cancel).toHaveBeenCalled();
});

test.each<[string, RecognitionService['recognize'], string]>([
  ['a typed failure', async () => { throw new ProxyError('capReached'); }, 'capReached'],
  ['a Worker timeout', async () => { throw new ProxyError('timeout'); }, 'timeout'],
  ['an unexpected failure', async () => { throw new Error('private body'); }, 'upstream'],
  ['a synchronous failure', () => { throw new Error('private body'); }, 'upstream'],
  ['a malformed response', async () => ({ ...response, outcome: 'recognized' }), 'invalidOutput'],
])('%s is a failure with a code only', async (_name, recognize, code) => {
  expect(await attempt(recognize).result).toEqual({ kind: 'failed', code });
});

test('an adapter that ignores its signal is still cut off or aborted', async () => {
  const signals: (AbortSignal | undefined)[] = [];
  const never: RecognitionService['recognize'] = (_request, options) => { signals.push(options?.signal); return new Promise(() => {}); };
  const slow = attempt(never);
  slow.expire();
  expect(await slow.result).toEqual({ kind: 'failed', code: 'timeout', cutOff: true });
  const stopped = attempt(never);
  stopped.abort();
  expect(await stopped.result).toEqual({ kind: 'aborted' });
  expect(signals.map((signal) => signal?.aborted)).toEqual([true, true]);
});

test('an adapter that rejects on abort still reads as aborted, and an aborted signal sends nothing', async () => {
  const run = attempt((_request, options) => new Promise((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () => reject(new ProxyError('cancelled')));
  }));
  run.abort();
  expect(await run.result).toEqual({ kind: 'aborted' });
  const controller = new AbortController();
  controller.abort();
  const recognize = jest.fn();
  expect(await attemptRecognition({ service: { recognize }, request, signal: controller.signal })).toEqual({ kind: 'aborted' });
  expect(recognize).not.toHaveBeenCalled();
});
