import type { Migration } from '../migrations';

/** One FDC snapshot (FR-1). Null nutrients are unknown, never 0. */
const fdcColumns = `fdc_id INTEGER,
  description TEXT,
  data_type TEXT CHECK (data_type IN ('Survey (FNDDS)', 'Foundation', 'SR Legacy', 'Branded')),
  publication_version TEXT,
  kcal_per_100g REAL CHECK (kcal_per_100g >= 0),
  protein_g_per_100g REAL CHECK (protein_g_per_100g >= 0),
  carbs_g_per_100g REAL CHECK (carbs_g_per_100g >= 0),
  fat_g_per_100g REAL CHECK (fat_g_per_100g >= 0),
  grams_per_ml REAL CHECK (grams_per_ml > 0)`;

/**
 * Slice 9: Food Drafts, entries, items, sources; gate metric event types.
 * An item belongs to exactly one draft or entry; Confirm moves its rows instead of copying them.
 * gate_metric is rebuilt, as in v4, only to widen its event_type CHECK (SQLite cannot alter a CHECK).
 */
export const foodMigration: Migration = {
  version: 8,
  sql: `CREATE TABLE food_draft (
  id TEXT PRIMARY KEY NOT NULL,
  capture_type TEXT NOT NULL CHECK (capture_type IN ('photo', 'sentence')),
  text TEXT,
  described_text TEXT,
  photo_ref TEXT,
  captured_at INTEGER NOT NULL,
  meal_time INTEGER NOT NULL,
  day TEXT NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
  meal_slot_edited INTEGER NOT NULL DEFAULT 0 CHECK (meal_slot_edited IN (0, 1)),
  state TEXT NOT NULL CHECK (state IN ('captured', 'awaitingConsent', 'queued', 'inFlight', 'couldntProcess', 'nothingRecognized', 'reviewReady', 'discardPending')),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at INTEGER,
  error_code TEXT,
  discard_pending_at INTEGER,
  resume_state TEXT,
  warning_sign TEXT,
  escalation_id TEXT,
  text_checked INTEGER NOT NULL DEFAULT 0 CHECK (text_checked IN (0, 1)),
  active_input_ms INTEGER NOT NULL DEFAULT 0 CHECK (active_input_ms >= 0),
  corrections INTEGER NOT NULL DEFAULT 0 CHECK (corrections >= 0),
  resumed INTEGER NOT NULL DEFAULT 0 CHECK (resumed IN (0, 1)),
  CHECK (capture_type = 'photo' OR text IS NOT NULL),
  CHECK ((state = 'discardPending') = (discard_pending_at IS NOT NULL)),
  CHECK ((state = 'discardPending') = (resume_state IS NOT NULL))
);
CREATE INDEX food_draft_day ON food_draft(day);
CREATE TABLE food_entry (
  id TEXT PRIMARY KEY NOT NULL,
  capture_type TEXT NOT NULL CHECK (capture_type IN ('photo', 'sentence')),
  text TEXT,
  described_text TEXT,
  meal_time INTEGER NOT NULL,
  day TEXT NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'snack')),
  meal_slot_edited INTEGER NOT NULL DEFAULT 0 CHECK (meal_slot_edited IN (0, 1)),
  confirmed_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  warning_sign TEXT,
  escalation_id TEXT
);
CREATE INDEX food_entry_day ON food_entry(day);
CREATE TABLE food_item (
  id TEXT PRIMARY KEY NOT NULL,
  draft_id TEXT REFERENCES food_draft(id) ON DELETE CASCADE,
  entry_id TEXT REFERENCES food_entry(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  name TEXT NOT NULL,
  preparation TEXT,
  portion_text TEXT NOT NULL,
  portion_amount REAL CHECK (portion_amount > 0),
  portion_unit TEXT NOT NULL CHECK (portion_unit IN ('g', 'ml')),
  portion_grams REAL CHECK (portion_grams > 0),
  multiplier REAL NOT NULL DEFAULT 1 CHECK (multiplier > 0),
  exact_amount REAL CHECK (exact_amount > 0),
  grounding TEXT NOT NULL CHECK (grounding IN ('direct', 'recipe', 'unmatched')),
  assumptions_json TEXT NOT NULL,
  check_reasons_json TEXT NOT NULL,
  user_edited INTEGER NOT NULL DEFAULT 0 CHECK (user_edited IN (0, 1)),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  CHECK ((draft_id IS NULL) != (entry_id IS NULL))
);
CREATE INDEX food_item_draft ON food_item(draft_id);
CREATE INDEX food_item_entry ON food_item(entry_id);
CREATE TABLE food_item_source (
  item_id TEXT NOT NULL REFERENCES food_item(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  role TEXT NOT NULL CHECK (role IN ('direct', 'ingredient')),
  ingredient_name TEXT,
  ingredient_grams REAL CHECK (ingredient_grams > 0),
  ${fdcColumns},
  PRIMARY KEY (item_id, position),
  CHECK (role = 'ingredient' OR fdc_id IS NOT NULL),
  CHECK (role = 'direct' OR (ingredient_name IS NOT NULL AND ingredient_grams IS NOT NULL))
);
CREATE TABLE food_item_alternative (
  item_id TEXT NOT NULL REFERENCES food_item(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 2),
  name TEXT NOT NULL,
  ${fdcColumns},
  PRIMARY KEY (item_id, position)
);
CREATE TABLE food_fragment (
  id TEXT PRIMARY KEY NOT NULL,
  draft_id TEXT NOT NULL REFERENCES food_draft(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  text TEXT NOT NULL
);
CREATE INDEX food_fragment_draft ON food_fragment(draft_id);
CREATE TABLE gate_metric_v8 (
  id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('food_active_input',
    'food_photo_0_corrections', 'food_photo_1_correction', 'food_photo_2_plus_corrections', 'food_photo_resumed',
    'food_sentence_0_corrections', 'food_sentence_1_correction', 'food_sentence_2_plus_corrections', 'food_sentence_resumed',
    'recognition_wait', 'recognition_timeout', 'recognition_failed', 'capture_to_confirmed_photo', 'capture_to_confirmed_sentence',
    'set_logging', 'set_edit', 'unclean_exit')),
  duration_ms INTEGER CHECK (event_type != 'unclean_exit' OR duration_ms IS NULL),
  build TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
INSERT INTO gate_metric_v8 SELECT id, event_type, duration_ms, build, recorded_at FROM gate_metric;
DROP TABLE gate_metric;
ALTER TABLE gate_metric_v8 RENAME TO gate_metric;
CREATE INDEX gate_metric_recorded_at ON gate_metric(recorded_at);`,
};
