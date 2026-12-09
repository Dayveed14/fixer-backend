/* ===========================
   ARTICLE MODEL
   Queries used by the content automation. (The admin article pages
   still query from Article.Controller.js.)
=========================== */
const db = require("../config/db");

/** Recent titles, newest first, so the AI doesn't repeat a topic. */
async function recentTitles(limit = 40) {
  const [rows] = await db.query("SELECT title FROM articles ORDER BY created_at DESC LIMIT ?", [limit]);
  return rows.map((r) => r.title);
}

async function slugExists(slug) {
  const [rows] = await db.query("SELECT id FROM articles WHERE slug = ? LIMIT 1", [slug]);
  return rows.length > 0;
}

/** Saves an AI-written article. Returns its id. */
async function createFromAi(a) {
  const [result] = await db.query(
    `INSERT INTO articles
       (title, slug, excerpt, content, hero_image, image_alt, category, tags, featured, status, author_id, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'ai')`,
    [a.title, a.slug, a.excerpt, a.content, a.hero_image, a.image_alt, a.category, a.tags, a.status, a.author_id],
  );
  return result.insertId;
}

/**
 * Saves a starter article (scripts/seed-articles.js), dated `weeksAgo`
 * weeks back so the blog reads in a natural order. Returns its id.
 */
async function createStarter(a, weeksAgo = 0) {
  const [result] = await db.query(
    `INSERT INTO articles
       (title, slug, excerpt, content, hero_image, image_alt, category, tags, featured, status, author_id, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, 'starter', NOW() - INTERVAL ? WEEK)`,
    [a.title, a.slug, a.excerpt, a.content, a.hero_image, a.image_alt, a.category, a.tags, a.featured ? 1 : 0, a.author_id, weeksAgo],
  );
  return result.insertId;
}

module.exports = { recentTitles, slugExists, createFromAi, createStarter };
