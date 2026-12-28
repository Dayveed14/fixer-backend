/* ===========================
   PUBLISHED LISTS — the public article and video lists
   Shown on the home page and blog, so they're remembered for a minute.
   Call clear() after any change to articles or videos.
=========================== */
const db = require("../config/db");
const memo = require("../utils/memo");

const articles = memo(async () => {
  const [rows] = await db.query(`
      SELECT
        articles.id,
        articles.title,
        articles.slug,
        articles.excerpt,
        articles.hero_image,
        articles.image_alt,
        articles.category,
        articles.tags,
        articles.views,
        articles.created_at,
        CONCAT(users.first_name, ' ', users.last_name) AS author

      FROM articles

      INNER JOIN users
        ON users.id = articles.author_id

      WHERE articles.status = 'published'

      ORDER BY articles.created_at DESC
    `);
  return rows;
});

const videos = memo(async () => {
  const [rows] = await db.query(`
      SELECT
        diy_videos.id,
        diy_videos.title,
        diy_videos.slug,
        diy_videos.excerpt,
        diy_videos.video_url,
        diy_videos.thumbnail_url,
        diy_videos.category,
        diy_videos.tags,
        diy_videos.views,
        diy_videos.created_at,
        users.first_name,
        users.last_name

      FROM diy_videos

      INNER JOIN users
        ON users.id = diy_videos.author_id

      WHERE diy_videos.status = 'published'

      ORDER BY diy_videos.created_at DESC

      LIMIT 4
    `);
  return rows;
});

function clear() {
  articles.clear();
  videos.clear();
}

module.exports = { articles, videos, clear };
