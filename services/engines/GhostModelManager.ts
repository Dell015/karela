/**
 * Ghost Model Manager
 *
 * Manages the lifecycle of the Adaptive Ghost model:
 * - Loads historical runs from SQLite
 * - Builds/rebuilds the decay model
 * - Persists the model locally (SQLite)
 * - Provides a distance-over-time opponent, independent of route
 * - Calibrates after each new run
 *
 * Fallback hierarchy (per README spec):
 * 1. Adaptive Ghost (Synthetic Best Run) — if ≥3 runs exist
 * 2. Personal Ghost (static PB replay) — if <3 runs but ≥1 exists
 * 3. Ani Pacer (beginner ghost) — if no runs exist
 */

import { db } from "../database/sqlite/database";
import {
    buildDecayModel,
    calibrateModel,
    DecayModel,
    HistoricalRun,
} from "./AdaptiveGhostEngine";
import { ANI_PACER_SPEED_MPS, buildDistanceProfile, type GhostTarget } from "../tracker/GhostEngine";

// ============================================================
// SQLite Schema for Model Persistence
// ============================================================

export const initGhostModelTable = () => {
  db.execSync(`
    CREATE TABLE IF NOT EXISTS ghost_model (
      id INTEGER PRIMARY KEY DEFAULT 1,
      p_baseline REAL,
      lambda REAL,
      t_fatigue REAL,
      confidence REAL,
      last_updated INTEGER,
      run_count INTEGER
    );
  `);
  // Added 2026-11-30: model version (λ became per minute) and the calibration
  // corrections that now survive the daily rebuild. ALTER fails harmlessly
  // when the column already exists.
  for (const col of ["model_version INTEGER", "cal_baseline REAL", "cal_lambda REAL", "cal_fatigue REAL"]) {
    try {
      db.execSync(`ALTER TABLE ghost_model ADD COLUMN ${col};`);
    } catch {}
  }
};

/** 2 = λ per minute with stored calibration. Older saved models are rebuilt. */
const MODEL_VERSION = 2;

// ============================================================
// DATA ACCESS
// ============================================================

/** ghost_runs and ghost_model rows as SQLite returns them. */
type GhostRunRow = { id: number; date: number; distance: number; duration: number; avg_speed: number; path_data: string };
type ModelRow = {
  p_baseline: number; lambda: number; t_fatigue: number; confidence: number;
  last_updated: number; run_count: number; model_version: number | null;
  cal_baseline: number | null; cal_lambda: number | null; cal_fatigue: number | null;
};

/**
 * Loads all historical runs from the last 4 weeks.
 */
export const getRecentRuns = (): HistoricalRun[] => {
  const fourWeeksAgo = Date.now() - 28 * 24 * 60 * 60 * 1000;

  const rows = db.getAllSync(
    `SELECT id, date, distance, duration, avg_speed, path_data
     FROM ghost_runs
     WHERE date >= ? AND path_data IS NOT NULL
     ORDER BY date DESC`,
    [fourWeeksAgo]
  ) as GhostRunRow[];

  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    distance: r.distance,
    duration: r.duration,
    avg_speed: r.avg_speed,
    path_data: r.path_data,
  }));
};

/**
 * Loads the persisted decay model from SQLite, or returns null.
 */
export const loadModel = (): DecayModel | null => {
  initGhostModelTable();

  const row = db.getFirstSync(
    `SELECT * FROM ghost_model WHERE id = 1`
  ) as ModelRow | null;

  if (!row || !row.p_baseline) return null;
  // A model saved with λ per second would be read as per minute: rebuild it.
  if (row.model_version !== MODEL_VERSION) return null;

  return {
    P_baseline: row.p_baseline,
    lambda: row.lambda,
    t_fatigue: row.t_fatigue,
    confidence: row.confidence,
    lastUpdated: row.last_updated,
    runCount: row.run_count,
    calibration: {
      baseline: row.cal_baseline ?? 1,
      lambda: row.cal_lambda ?? 1,
      fatigueS: row.cal_fatigue ?? 0,
    },
  };
};

/**
 * Persists the decay model to SQLite.
 */
export const saveModel = (model: DecayModel) => {
  initGhostModelTable();

  db.runSync(
    `INSERT OR REPLACE INTO ghost_model
       (id, p_baseline, lambda, t_fatigue, confidence, last_updated, run_count, model_version, cal_baseline, cal_lambda, cal_fatigue)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      model.P_baseline,
      model.lambda,
      model.t_fatigue,
      model.confidence,
      model.lastUpdated,
      model.runCount,
      MODEL_VERSION,
      model.calibration?.baseline ?? 1,
      model.calibration?.lambda ?? 1,
      model.calibration?.fatigueS ?? 0,
    ]
  );
};

// ============================================================
// PUBLIC API
// ============================================================

export type GhostType = "adaptive" | "personal_best" | "ani_pacer";

/**
 * Research study arm (services/localSettings.ts): "adaptive" and "none" use
 * the normal hierarchy; "static" keeps the personal-best Ghost throughout.
 */
export type StudyGroup = "none" | "adaptive" | "static";

export type GhostResult = GhostTarget & {
  metadata: { baselinePace: number; predictedFatigue: number; confidence: number };
};

/** Choose the RQ1 opponent once; changing flags never changes its distance schedule. */
export const getGhost = (options: { studyGroup?: StudyGroup } = {}): GhostResult => {
  const runs = getRecentRuns();
  if (!runs.length) return {
    type: "ani_pacer",
    speedMps: ANI_PACER_SPEED_MPS,
    metadata: { baselinePace: ANI_PACER_SPEED_MPS, predictedFatigue: 600, confidence: 0 },
  };
  if (runs.length < 3 || options.studyGroup === "static") {
    // Preserve the existing best-run selection criterion: greatest saved distance.
    const bestRun = runs.reduce((best, run) => run.distance > best.distance ? run : best);
    return {
      type: "personal_best",
      samples: buildDistanceProfile(bestRun),
      metadata: { baselinePace: bestRun.duration > 0 ? bestRun.distance / bestRun.duration : ANI_PACER_SPEED_MPS, predictedFatigue: 600, confidence: 0.1 },
    };
  }
  let model = loadModel();
  const isStale = !model || Date.now() - model.lastUpdated > 24 * 60 * 60 * 1000;
  const hasNewRuns = model && runs.length > model.runCount;
  if (!model || isStale || hasNewRuns) {
    model = buildDecayModel(runs, model?.calibration);
    saveModel(model);
  }
  return {
    type: "adaptive",
    model,
    metadata: { baselinePace: model.P_baseline, predictedFatigue: model.t_fatigue, confidence: model.confidence },
  };
};

/**
 * What quest generation needs (QA M5): the last 4 weeks of runs, and the
 * fitted fatigue model once there are 3 or more (the same rule the Ghost
 * uses). Without enough runs the model is null and quests use the level.
 */
export const questInputs = (): { decayModel: DecayModel | null; runHistory: HistoricalRun[] } => {
  try {
    const runHistory = getRecentRuns();
    const ghost = getGhost();
    return { decayModel: ghost.type === "adaptive" ? ghost.model : null, runHistory };
  } catch {
    return { decayModel: null, runHistory: [] };
  }
};

/**
 * Called after each completed run to update the model.
 * This is the reinforcement feedback loop.
 */
export const onRunCompleted = (completedRun: HistoricalRun): DecayModel => {
  let model = loadModel();

  if (!model) {
    // First time building — use all available runs
    const runs = getRecentRuns();
    model = buildDecayModel(runs);
  } else {
    // Calibrate the existing model with the new run
    model = calibrateModel(model, completedRun);
  }

  saveModel(model);
  return model;
};
