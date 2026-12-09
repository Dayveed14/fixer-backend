#!/usr/bin/env node
/* ===========================
   Loads the ten starter articles (db/seed/starterArticles.js) so the
   blog has content from day one. Safe to run more than once: articles
   whose slug already exists are skipped.

   npm run seed:articles               # publish them (no cover photos)
   npm run seed:articles -- --photos   # also fetch Pixabay cover photos
                                       # (needs PIXABAY_API_KEY + Cloudinary)
   npm run seed:articles -- --dry-run  # list what would be added

   Run against production from your computer by pointing the DB_*
   variables at it, or from Render's Shell: npm run seed:articles
   Articles are published under the first admin (or CONTENT_AUTHOR_EMAIL),
   marked source = 'starter', and dated a week apart going back.
=========================== */
require("dotenv").config();

const { seedStarterArticles } = require("../services/starterArticles");

if (require.main === module) {
  const args = process.argv.slice(2);
  seedStarterArticles({ photos: args.includes("--photos"), dryRun: args.includes("--dry-run") })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(`Failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = { seedStarterArticles };
