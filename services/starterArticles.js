/* ===========================
   STARTER ARTICLES
   Publishes the ten ready-written guides in db/seed/starterArticles.js
   so the blog has content from day one. Used by the admin button
   (POST /api/automation/starter-articles) and by
   scripts/seed-articles.js. Safe to run more than once: articles whose
   slug already exists are skipped (including ones you wrote yourself).
=========================== */
const STARTERS = require("../db/seed/starterArticles");
const { articleHtml } = require("./contentAutomation");
const { coverPhoto } = require("./stockPhotoService");
const Article = require("../models/Article.model");
const User = require("../models/User.model");
const { toSlug } = require("../utils/validate");

async function seedStarterArticles({ photos = false, dryRun = false, log = console.log } = {}) {
  const author = await User.findContentAuthor();
  if (!author) throw new Error("No admin account found. Create an admin first, or set CONTENT_AUTHOR_EMAIL.");

  const added = [];
  const skipped = [];
  // The first article in the file is the newest.
  for (const [i, a] of STARTERS.entries()) {
    const slug = toSlug(a.title);
    if (await Article.slugExists(slug)) {
      skipped.push(slug);
      log(`skip   ${slug} (already there)`);
      continue;
    }
    if (dryRun) {
      added.push({ slug });
      log(`would add  ${slug}`);
      continue;
    }
    const photo = photos ? await coverPhoto(a.image_query) : null;
    const id = await Article.createStarter(
      {
        title: a.title,
        slug,
        excerpt: a.excerpt,
        content: articleHtml(a, photo?.credit),
        hero_image: photo?.url || null,
        image_alt: photo ? a.title : null,
        category: a.category,
        tags: a.tags.join(", "),
        featured: false,
        author_id: author.id,
      },
      i + 1,
    );
    added.push({ id, slug });
    log(`added  ${slug}${photo ? " (with cover photo)" : ""}`);
  }
  log(`\n${dryRun ? "Would add" : "Added"} ${added.length}, skipped ${skipped.length}. Author: ${author.email}`);
  return { added, skipped };
}

/** How many starter articles haven't been added yet (for the admin button). */
async function remainingCount() {
  const slugs = STARTERS.map((a) => toSlug(a.title));
  const [rows] = await require("../config/db").query("SELECT slug FROM articles WHERE slug IN (?)", [slugs]);
  return slugs.length - rows.length;
}

module.exports = { seedStarterArticles, remainingCount, STARTERS };
