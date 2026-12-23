import assert from 'node:assert/strict';
import { test } from 'node:test';
import { meal, mealSet, record } from '../testing';
import { assessCoverage, coverageQueries, dishesSchema } from './coverage';
import { createFdcClient, per100gFrom } from './fdc';
import { mealSetSchema, referenceNutrients, unusableRecords, type Meal } from './meal-set';

const full = (change: (meals: Meal[]) => void = () => {}) => {
  const meals = Array.from({ length: 40 }, (_, index) => meal({
    id: `m${index}`, repeat: index < 10, ...(index >= 30 ? { items: [{ id: 'rice', name: 'Rice', aliases: [], acceptableFdcIds: [] }] } : {}),
  }));
  change(meals);
  return mealSetSchema.safeParse(mealSet(meals));
};

test('accepts the FR-1 set and rejects anything short of it', () => {
  assert.ok(full().success);
  assert.ok(!full((meals) => { meals.pop(); }).success, '39 meals');
  assert.ok(!full((meals) => { meals[29] = { ...meals[30], id: 'm29' }; }).success, '29 weighed');
  assert.ok(!full((meals) => { meals[10].repeat = true; }).success, '11 repeats');
  assert.ok(!full((meals) => { meals[1].id = 'm0'; }).success, 'duplicate id');
  assert.ok(!full((meals) => { meals[0].correction.itemId = 'soup'; }).success, 'correction without an item');
  assert.ok(!full((meals) => { meals[0].photo = 'photos/../../secret.jpg'; }).success, 'photo outside the folder');
  assert.ok(!full((meals) => { meals[0].items.push({ id: 'tea', name: 'Tea', aliases: [], acceptableFdcIds: [] }); }).success, 'half-weighed meal');
});

test('computes reference nutrients from weights, and none for an unweighed meal', () => {
  const totals = referenceNutrients(meal(), [record]);
  assert.equal(totals?.kcal, 200);
  assert.equal(totals?.proteinG, 20);
  assert.equal(referenceNutrients(meal({ items: [{ id: 'rice', name: 'Rice', aliases: [], acceptableFdcIds: [] }] }), []), null);
  assert.deepEqual(unusableRecords(mealSet([meal()]), []), [1]);
  assert.deepEqual(unusableRecords(mealSet([meal()]), [{ ...record, per100g: { ...record.per100g, kcal: null } }]), [1]);
});

const dish = (cuisine: string, mealSharePct: number, coverage: unknown, brand: string | null = null) => ({ name: `${cuisine} dish`, cuisine, brand, mealSharePct, coverage });
const assess = (...dishes: unknown[]) => assessCoverage(dishesSchema.parse({ version: 1, dishes }));

test('requires coverage only for cuisines at 10% or more of meals', () => {
  const direct = { kind: 'direct', fdcId: 1 }, none = { kind: 'none' };
  assert.ok(assess(dish('A', 91, direct), dish('B', 9, none)).passed);
  assert.ok(!assess(dish('A', 90, direct), dish('B', 10, none)).passed);
  assert.ok(!assess(dish('A', 85, direct), dish('B', 5, direct), dish('b ', 10, none)).passed, 'shares add up within a cuisine');
  assert.ok(!assess(dish('A', 100, { kind: 'recipe', ingredients: [{ name: 'x', fdcId: 1 }, { name: 'y', fdcId: null }] })).passed, 'ungrounded ingredient');
  assert.ok(!assess(dish('A', 95, direct), dish('B', 5, { kind: 'unchecked' })).passed, 'unchecked dish');
  assert.throws(() => assess(dish('A', 40, direct)), /about 100%/);
});

test('looks up Branded records only when a brand is named', async () => {
  const dishes = dishesSchema.parse({ version: 1, dishes: [dish('A', 50, { kind: 'unchecked', ingredients: ['Red lentils'] }), dish('B', 50, { kind: 'unchecked' }, 'Acme')] });
  assert.deepEqual(coverageQueries(dishes), [{ query: 'A dish', branded: false }, { query: 'Red lentils', branded: false }, { query: 'Acme B dish', branded: true }]);
  const bodies: { query: string; dataType: string[] }[] = [];
  const client = createFdcClient('test-key', async (url, init) => {
    assert.ok(!String(url).includes('test-key'));
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ foods: [] });
  });
  await client.search('Crème brûlée!', false);
  await client.search('Acme bar', true);
  assert.equal(bodies[0].query, 'creme brulee');
  assert.ok(!bodies[0].dataType.includes('Branded'));
  assert.ok(bodies[1].dataType.includes('Branded'));
});

test('reads Foundation energy from Atwater values and keeps missing nutrients unknown', () => {
  assert.deepEqual(per100gFrom([{ number: '957', amount: 359 }, { number: '958', amount: 370 }, { number: '203', amount: 0 }]), { kcal: 370, proteinG: 0, carbsG: null, fatG: null });
  assert.equal(per100gFrom([{ number: '958', amount: 370 }, { number: '208', amount: 365 }]).kcal, 365);
});
