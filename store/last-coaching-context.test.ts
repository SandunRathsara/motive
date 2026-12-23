import { useLastCoachingContext } from './last-coaching-context';

test('holds the last body sent and clears it', () => {
  const store = () => useLastCoachingContext.getState();
  expect(store().sent).toBeNull();
  store().hold({ body: '{"question":"a"}', at: 1 });
  store().hold({ body: '{"question":"b"}', at: 2 });
  expect(store().sent).toEqual({ body: '{"question":"b"}', at: 2 });
  store().clear();
  expect(store().sent).toBeNull();
});
