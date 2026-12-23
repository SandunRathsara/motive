import { migrations } from './migrations';
import { migrateRecord } from './runner';
import { nodeExecutor } from './testing/node-executor';

test('v11 keeps the Profile row and dates its age from created_at', async () => {
  const db = nodeExecutor();
  try {
    expect(await migrateRecord(db, async () => {}, migrations.slice(0, 10))).toBeNull();
    await db.run('INSERT INTO profile VALUES (1, ?, ?, ?, ?, ?, ?, ?)', ['male', 35, 180.5, 1.5, 80.2, '{"kind":"typed"}', 1000]);
    expect(await migrateRecord(db, async () => {}, migrations)).toBeNull();
    expect(await db.getAll('SELECT * FROM profile')).toEqual([{
      id: 1, sex: 'male', age: 35, age_recorded_at: 1000, height_cm: 180.5, activity_level: 1.5,
      weight_kg: 80.2, weight_origin_json: '{"kind":"typed"}', created_at: 1000,
    }]);
    await expect(db.run('UPDATE profile SET age_recorded_at = NULL')).rejects.toThrow();
    await expect(db.run('UPDATE profile SET id = 2')).rejects.toThrow();
  } finally { await db.close(); }
});
