import { safetyMigration } from './migrations.d/v05-safety';
import { planChangesMigration } from './migrations.d/v06-plan-changes';
import { consentMigration } from './migrations.d/v07-consent';
import { foodMigration } from './migrations.d/v08-food';
import { nutritionReviewMigration } from './migrations.d/v09-nutrition-review';
import { coachMigration } from './migrations.d/v10-coach';
import { profileEditMigration } from './migrations.d/v11-profile-edit';

export interface Migration { readonly version: number; readonly sql: string }

/** Append only. recorded_at is UTC Unix epoch milliseconds (INTEGER). */
export const migrations: readonly Migration[] = [{
  version: 1,
  sql: `CREATE TABLE gate_metric (
  id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('food_active_input', 'recognition_wait', 'set_logging', 'unclean_exit')),
  duration_ms INTEGER CHECK (event_type != 'unclean_exit' OR duration_ms IS NULL),
  build TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX gate_metric_recorded_at ON gate_metric(recorded_at);`,
}, {
  version: 2,
  sql: `CREATE TABLE health_sample (
  id TEXT PRIMARY KEY NOT NULL,
  hk_uuid TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('bodyMass', 'sleep', 'restingHeartRate', 'hrv', 'workout')),
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL CHECK (end_ms >= start_ms),
  value REAL,
  unit TEXT,
  sleep_stage TEXT CHECK (sleep_stage IN ('inBed', 'awake', 'asleepCore', 'asleepDeep', 'asleepREM', 'asleepUnspecified')),
  activity_type INTEGER CHECK (activity_type >= 0),
  source_bundle_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_version TEXT,
  source_product_type TEXT,
  source_os_version TEXT,
  device_present INTEGER NOT NULL CHECK (device_present IN (0, 1)),
  device_model TEXT,
  device_manufacturer TEXT,
  device_hardware_version TEXT,
  device_software_version TEXT,
  device_name TEXT,
  user_entered INTEGER NOT NULL CHECK (user_entered IN (0, 1)),
  CHECK (
    (type IN ('bodyMass', 'hrv', 'restingHeartRate') AND value IS NOT NULL AND value > 0 AND
      unit IS NOT NULL AND unit = CASE type WHEN 'bodyMass' THEN 'kg' WHEN 'hrv' THEN 'ms' ELSE 'bpm' END AND
      sleep_stage IS NULL AND activity_type IS NULL) OR
    (type = 'sleep' AND sleep_stage IS NOT NULL AND value IS NULL AND unit IS NULL AND activity_type IS NULL) OR
    (type = 'workout' AND activity_type IS NOT NULL AND value IS NULL AND unit IS NULL AND sleep_stage IS NULL)
  )
);
CREATE INDEX health_sample_type_start ON health_sample(type, start_ms);
CREATE TABLE signal_availability (
  type TEXT PRIMARY KEY NOT NULL CHECK (type IN ('bodyMass', 'sleep', 'restingHeartRate', 'hrv', 'workout')),
  state TEXT NOT NULL CHECK (state IN ('unavailableOnDevice', 'notRequested', 'requested')),
  read_state TEXT CHECK (read_state IN ('hasSamples', 'noReadableSamples', 'queryError')),
  last_query_at INTEGER,
  last_sample_at INTEGER,
  CHECK (state = 'requested' OR read_state IS NULL)
);
CREATE TABLE health_sync_anchor (
  type TEXT PRIMARY KEY NOT NULL CHECK (type IN ('bodyMass', 'sleep', 'restingHeartRate', 'hrv', 'workout')),
  anchor TEXT,
  backfill_start_ms INTEGER NOT NULL
);`,
}, {
  version: 3,
  // Static insert-only content: lib must never import features/workouts. A parity test guards the seed.
  sql: `CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sex TEXT NOT NULL,
  age INTEGER NOT NULL,
  height_cm REAL NOT NULL,
  activity_level REAL NOT NULL,
  weight_kg REAL NOT NULL,
  weight_origin_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE starting_estimate (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  value_kcal REAL NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE plan_version (
  number INTEGER PRIMARY KEY NOT NULL CHECK (number > 0),
  created_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  source_ref INTEGER,
  snapshot_json TEXT NOT NULL,
  diff_json TEXT NOT NULL
);
CREATE TABLE exercise_library (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  muscle_group TEXT NOT NULL,
  equipment TEXT NOT NULL,
  bodyweight INTEGER NOT NULL CHECK (bodyweight IN (0, 1)),
  library_version INTEGER NOT NULL CHECK (library_version > 0)
);
INSERT INTO exercise_library (id, name, muscle_group, equipment, bodyweight, library_version) VALUES
('bench-press', 'Bench Press', 'chest', 'barbell', 0, 1),
('incline-dumbbell-press', 'Incline Dumbbell Press', 'chest', 'dumbbell', 0, 1),
('push-up', 'Push-up', 'chest', 'none', 1, 1),
('lat-pulldown', 'Lat Pulldown', 'back', 'machine', 0, 1),
('barbell-row', 'Barbell Row', 'back', 'barbell', 0, 1),
('seated-cable-row', 'Seated Cable Row', 'back', 'cable', 0, 1),
('dumbbell-shoulder-press', 'Dumbbell Shoulder Press', 'shoulders', 'dumbbell', 0, 1),
('dumbbell-lateral-raise', 'Dumbbell Lateral Raise', 'shoulders', 'dumbbell', 0, 1),
('machine-shoulder-press', 'Machine Shoulder Press', 'shoulders', 'machine', 0, 1),
('barbell-curl', 'Barbell Curl', 'biceps', 'barbell', 0, 1),
('dumbbell-curl', 'Dumbbell Curl', 'biceps', 'dumbbell', 0, 1),
('cable-curl', 'Cable Curl', 'biceps', 'cable', 0, 1),
('cable-triceps-pushdown', 'Cable Triceps Pushdown', 'triceps', 'cable', 0, 1),
('dumbbell-overhead-triceps-extension', 'Dumbbell Overhead Triceps Extension', 'triceps', 'dumbbell', 0, 1),
('lying-triceps-extension', 'Lying Triceps Extension', 'triceps', 'barbell', 0, 1),
('back-squat', 'Back Squat', 'quadriceps', 'barbell', 0, 1),
('leg-press', 'Leg Press', 'quadriceps', 'machine', 0, 1),
('leg-extension', 'Leg Extension', 'quadriceps', 'machine', 0, 1),
('romanian-deadlift', 'Romanian Deadlift', 'hamstrings', 'barbell', 0, 1),
('lying-leg-curl', 'Lying Leg Curl', 'hamstrings', 'machine', 0, 1),
('seated-leg-curl', 'Seated Leg Curl', 'hamstrings', 'machine', 0, 1),
('barbell-hip-thrust', 'Barbell Hip Thrust', 'glutes', 'barbell', 0, 1),
('glute-bridge', 'Glute Bridge', 'glutes', 'none', 1, 1),
('cable-kickback', 'Cable Kickback', 'glutes', 'cable', 0, 1),
('standing-calf-raise', 'Standing Calf Raise', 'calves', 'machine', 0, 1),
('seated-calf-raise', 'Seated Calf Raise', 'calves', 'machine', 0, 1),
('bodyweight-calf-raise', 'Bodyweight Calf Raise', 'calves', 'none', 1, 1),
('crunch', 'Crunch', 'core', 'none', 1, 1),
('reverse-crunch', 'Reverse Crunch', 'core', 'none', 1, 1),
('cable-crunch', 'Cable Crunch', 'core', 'cable', 0, 1);`,
}, {
  version: 4,
  // Slice 5. No FK to plan state: Template Exercises live in plan JSON, so their ids are plain text.
  // gate_metric is rebuilt only to widen its event_type CHECK with 'set_edit' (SQLite cannot alter a CHECK).
  sql: `CREATE TABLE workout_session (
  id TEXT PRIMARY KEY NOT NULL,
  template_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER CHECK (ended_at IS NULL OR ended_at >= started_at),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  deload INTEGER NOT NULL DEFAULT 0 CHECK (deload IN (0, 1)),
  prescription_json TEXT NOT NULL,
  CHECK (completed = 0 OR ended_at IS NOT NULL)
);
CREATE INDEX workout_session_started_at ON workout_session(started_at);
CREATE UNIQUE INDEX workout_session_one_active ON workout_session((1)) WHERE ended_at IS NULL;
CREATE TABLE set_entry (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES workout_session(id) ON DELETE CASCADE,
  template_exercise_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  set_index INTEGER NOT NULL CHECK (set_index >= 0),
  type TEXT NOT NULL CHECK (type IN ('working', 'warmup')),
  load_kg REAL CHECK (load_kg IS NULL OR load_kg >= 0),
  reps INTEGER NOT NULL CHECK (reps > 0),
  committed_at INTEGER NOT NULL,
  edited_at INTEGER
);
CREATE INDEX set_entry_session ON set_entry(session_id, template_exercise_id, set_index);
CREATE INDEX set_entry_template_exercise ON set_entry(template_exercise_id);
CREATE INDEX set_entry_exercise ON set_entry(exercise_id);
CREATE TABLE progression_cache (
  template_exercise_id TEXT PRIMARY KEY NOT NULL,
  recommended_sets_json TEXT NOT NULL,
  stall_json TEXT NOT NULL,
  source_session_ids_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE gate_metric_v4 (
  id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('food_active_input', 'recognition_wait', 'set_logging', 'set_edit', 'unclean_exit')),
  duration_ms INTEGER CHECK (event_type != 'unclean_exit' OR duration_ms IS NULL),
  build TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
INSERT INTO gate_metric_v4 SELECT id, event_type, duration_ms, build, recorded_at FROM gate_metric;
DROP TABLE gate_metric;
ALTER TABLE gate_metric_v4 RENAME TO gate_metric;
CREATE INDEX gate_metric_recorded_at ON gate_metric(recorded_at);`,
}, safetyMigration, planChangesMigration, consentMigration, foodMigration, nutritionReviewMigration, coachMigration, profileEditMigration];
