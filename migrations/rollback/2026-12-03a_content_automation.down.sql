-- Reverses 2026-12-03a. AI-made articles and videos stay; they just
-- stop being marked as AI-made, and the run history is lost.
DROP TABLE IF EXISTS content_runs;
ALTER TABLE diy_videos DROP INDEX uq_diy_videos_youtube, DROP COLUMN youtube_id, DROP COLUMN source;
ALTER TABLE articles DROP COLUMN source;
