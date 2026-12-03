-- =====================================================================
-- 2026-12-03 (a): automatic content
-- - articles.source / diy_videos.source: 'manual' (typed by an admin)
--   or 'ai' (written by the weekly automation), so admins can tell them apart.
-- - diy_videos.youtube_id: the YouTube video a found video points to;
--   unique, so the same video is never added twice.
-- - content_runs: one row per automation run (what it did or why not),
--   shown in the admin pages.
-- Rollback: migrations/rollback/2026-12-03a_content_automation.down.sql
-- =====================================================================

ALTER TABLE articles
  ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'manual';

ALTER TABLE diy_videos
  ADD COLUMN source     VARCHAR(20) NOT NULL DEFAULT 'manual',
  ADD COLUMN youtube_id VARCHAR(20) NULL,
  ADD UNIQUE KEY uq_diy_videos_youtube (youtube_id);

CREATE TABLE IF NOT EXISTS content_runs (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  kind         VARCHAR(20)  NOT NULL,             -- article | videos
  trigger_type VARCHAR(20)  NOT NULL,             -- schedule | admin
  status       VARCHAR(20)  NOT NULL,             -- success | skipped | failed
  detail       VARCHAR(500) NULL,
  entity_ids   VARCHAR(200) NULL,                 -- article id, or video ids "4,5"
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_content_runs_kind (kind, status, created_at)
);
