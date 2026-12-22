export const migrations = {
  question: `CREATE TABLE IF NOT EXISTS question (
    id BINARY(16) PRIMARY KEY, kind VARCHAR(32) NOT NULL, subject_id VARCHAR(64) NOT NULL,
    version_id VARCHAR(64) NOT NULL DEFAULT '', project_id VARCHAR(32) NOT NULL,
    origin_key VARCHAR(200) NOT NULL, deadline BIGINT NOT NULL, created_at BIGINT NOT NULL, definition JSON NOT NULL,
    UNIQUE KEY question_identity (origin_key),
    INDEX question_project (project_id,created_at), INDEX question_subject (subject_id,created_at),
    INDEX question_version (version_id), INDEX question_created (created_at)
  )`,
  ledger: `CREATE TABLE IF NOT EXISTS ledger (
    question_id BINARY(16) NOT NULL, seq INT NOT NULL, at_ms BIGINT NOT NULL, type VARCHAR(24) NOT NULL,
    dedupe VARCHAR(128) NOT NULL, body JSON NOT NULL,
    PRIMARY KEY (question_id,seq), UNIQUE KEY ledger_idempotency (question_id,dedupe)
  )`,
  project: `CREATE TABLE IF NOT EXISTS odds_project (
    project_id VARCHAR(32) PRIMARY KEY, enabled BOOLEAN NOT NULL, settings JSON NOT NULL
  )`,
  state: `CREATE TABLE IF NOT EXISTS odds_state (
    item_key VARCHAR(120) PRIMARY KEY, body JSON NOT NULL
  )`,
  forecaster: `CREATE TABLE IF NOT EXISTS forecaster (
    id VARCHAR(80) PRIMARY KEY, kind VARCHAR(10) NOT NULL, label VARCHAR(80) NOT NULL,
    opted_in BOOLEAN NOT NULL DEFAULT FALSE, declared_by VARCHAR(80)
  )`,
  score: `CREATE TABLE IF NOT EXISTS forecaster_score (
    question_id BINARY(16) NOT NULL, forecaster_id VARCHAR(80) NOT NULL, outcome_at BIGINT NOT NULL,
    brier DOUBLE NOT NULL, log_loss DOUBLE NOT NULL, p DOUBLE NOT NULL, y TINYINT NOT NULL,
    PRIMARY KEY (question_id, forecaster_id), INDEX forecaster_history (forecaster_id,outcome_at)
  )`,
  reality: `CREATE TABLE IF NOT EXISTS reality_check (
    question_id BINARY(16) NOT NULL, raised_at BIGINT NOT NULL, state VARCHAR(20) NOT NULL,
    actor VARCHAR(80) NOT NULL, note VARCHAR(500) NOT NULL, acted_at BIGINT NOT NULL,
    PRIMARY KEY (question_id,raised_at)
  )`,
  audit: `CREATE TABLE IF NOT EXISTS audit_event (
    id BINARY(16) PRIMARY KEY, at_ms BIGINT NOT NULL, actor VARCHAR(80) NOT NULL,
    action VARCHAR(40) NOT NULL, target VARCHAR(80) NOT NULL, detail JSON NOT NULL
  )`,
  budget: `CREATE TABLE IF NOT EXISTS ai_budget (
    month CHAR(7) PRIMARY KEY, reserved BIGINT NOT NULL DEFAULT 0
  )`,
} as const;
