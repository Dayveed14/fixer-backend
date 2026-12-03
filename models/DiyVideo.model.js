/* ===========================
   DIY VIDEO MODEL
   Queries used by the content automation (YouTube videos found for
   the DIY section). The admin video pages still query from
   DiyVideo.Controller.js.
=========================== */
const db = require("../config/db");

async function recentTitles(limit = 60) {
  const [rows] = await db.query("SELECT title FROM diy_videos ORDER BY created_at DESC LIMIT ?", [limit]);
  return rows.map((r) => r.title);
}

/** Which of these YouTube ids are already in the DIY section. */
async function existingYoutubeIds(ids) {
  if (!ids.length) return new Set();
  const [rows] = await db.query("SELECT youtube_id FROM diy_videos WHERE youtube_id IN (?)", [ids]);
  return new Set(rows.map((r) => r.youtube_id));
}

async function slugExists(slug) {
  const [rows] = await db.query("SELECT id FROM diy_videos WHERE slug = ? LIMIT 1", [slug]);
  return rows.length > 0;
}

/** Saves a found YouTube video as a draft. Returns its id. */
async function createDraftFromYoutube(v) {
  const [result] = await db.query(
    `INSERT INTO diy_videos
       (title, slug, excerpt, content, video_url, thumbnail_url, category, tags, featured, status, author_id, source, youtube_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'draft', ?, 'ai', ?)`,
    [v.title, v.slug, v.excerpt, v.content, v.video_url, v.thumbnail_url, v.category, v.tags, v.author_id, v.youtube_id],
  );
  return result.insertId;
}

module.exports = { recentTitles, existingYoutubeIds, slugExists, createDraftFromYoutube };
