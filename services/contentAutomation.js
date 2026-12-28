/* ===========================
   CONTENT AUTOMATION
   Once a week (triggered by GitHub Actions, see
   .github/workflows/weekly-content.yml):
   - ARTICLE: Gemini writes a practical article, Pixabay gives it a cover
     photo, and it's PUBLISHED straight away (CONTENT_ARTICLE_STATUS=draft
     to review first). The admin gets an email with the link.
   - VIDEOS: Gemini picks DIY topics, YouTube is searched for good
     tutorials, Gemini writes the notes, and they're saved as DRAFTS for
     an admin to approve in Admin → Videos.

   Safe to trigger more than once: each part is skipped if it already
   succeeded within the last CONTENT_EVERY_DAYS (default 7, minus a
   day of slack), and a database lock stops two runs overlapping.
   Admins can also run either part now from the admin pages.
=========================== */
const publishedLists = require("./publishedLists");
const db = require("../config/db");
const Article = require("../models/Article.model");
const DiyVideo = require("../models/DiyVideo.model");
const ContentRun = require("../models/ContentRun.model");
const User = require("../models/User.model");
const writer = require("./contentWriter");
const { coverPhoto } = require("./stockPhotoService");
const youtube = require("./youtubeService");
const sendMail = require("./mailService");
const escapeHtml = require("../utils/escapeHtml");
const { toSlug } = require("../utils/validate");

const envInt = (name, fallback, { min = 0 } = {}) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min ? n : fallback;
};
const appUrl = () => (process.env.APP_URL || "https://fixerng.app").replace(/\/+$/, "");
const everyDays = () => envInt("CONTENT_EVERY_DAYS", 7, { min: 1 });
const videosPerRun = () => envInt("CONTENT_VIDEOS_PER_RUN", 2, { min: 1 });
const articleStatus = () => (process.env.CONTENT_ARTICLE_STATUS === "draft" ? "draft" : "published");

class ContentError extends Error {
  constructor(message, code = "FAILED", status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/* ---------------- helpers ---------------- */

/** A slug not used yet: "title", "title-2", "title-3"… */
async function uniqueSlug(title, exists) {
  const base = (toSlug(title) || "fixer-guide").slice(0, 180);
  for (let i = 1; i < 50; i += 1) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await exists(slug))) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** The article as safe HTML (everything escaped; we add the tags). */
function articleHtml(a, credit) {
  const p = (text) => `<p>${escapeHtml(text)}</p>`;
  const parts = [p(a.intro)];
  for (const s of a.sections) {
    parts.push(`<h2>${escapeHtml(s.heading)}</h2>`);
    s.paragraphs.forEach((t) => parts.push(p(t)));
    if (s.bullets.length) parts.push(`<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`);
  }
  if (a.when_to_get_help) {
    parts.push("<h2>When to get a technician</h2>", p(a.when_to_get_help));
  }
  if (credit?.name && credit?.url && /^https:\/\/(www\.)?pixabay\.com\//.test(credit.url)) {
    parts.push(
      `<p><em>Cover image by <a href="${escapeHtml(credit.url)}" target="_blank" rel="noopener nofollow">${escapeHtml(credit.name)} on Pixabay</a>.</em></p>`,
    );
  }
  return parts.join("\n");
}

/** Video notes as plain text (the site turns blank lines into paragraphs). */
function videoText(n, video) {
  const lines = [];
  if (n.before_you_start.length) lines.push(`Before you start\n${n.before_you_start.map((b) => `• ${b}`).join("\n")}`);
  lines.push(`Steps\n${n.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`);
  if (n.when_to_get_help) lines.push(`When to get a technician\n${n.when_to_get_help}`);
  lines.push(`Video: "${video.title}" by ${video.channel} on YouTube.`);
  return lines.join("\n\n");
}

async function notifyAdmin(subject, html) {
  const to = process.env.CONTENT_NOTIFY_EMAIL || process.env.ADMIN_EMAIL;
  if (!to) return;
  try {
    await sendMail({ to, subject, html }, "notifications");
  } catch (err) {
    console.error("Content notification failed:", err.message);
  }
}

/** Rebuild the website so the sitemap includes the new article (optional). */
async function refreshWebsite() {
  const hook = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (!hook || !/^https:\/\//.test(hook)) return false;
  try {
    const res = await fetch(hook, { method: "POST", signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch (err) {
    console.error("Website rebuild hook failed:", err.message);
    return false;
  }
}

async function author() {
  const a = await User.findContentAuthor();
  if (!a) throw new ContentError("There's no admin account to publish under. Create one, or set CONTENT_AUTHOR_EMAIL.", "NO_AUTHOR", 409);
  return a;
}

/* ---------------- the article ---------------- */

async function createArticle({ trigger = "admin" } = {}) {
  try {
    const by = await author();
    const recentTitles = await Article.recentTitles(40);

    let draft;
    try {
      draft = await writer.writeArticle({ recentTitles });
    } catch (err) {
      if (err.code !== "BAD_OUTPUT") throw err;
      draft = await writer.writeArticle({ recentTitles }); // one more go
    }

    const slug = await uniqueSlug(draft.title, Article.slugExists);
    const photo = await coverPhoto(draft.image_query);
    const status = articleStatus();

    const id = await Article.createFromAi({
      title: draft.title,
      slug,
      excerpt: draft.excerpt,
      content: articleHtml(draft, photo?.credit),
      hero_image: photo?.url || null,
      image_alt: draft.image_alt || photo?.alt || draft.title,
      category: draft.category,
      tags: draft.tags.join(", "),
      status,
      author_id: by.id,
    });

    const link = status === "published" ? `${appUrl()}/userarticle/${slug}` : `${appUrl()}/admin/editarticle/${slug}`;
    await ContentRun.record({
      kind: "article",
      trigger,
      status: "success",
      detail: `${status === "published" ? "Published" : "Drafted"} "${draft.title}" (${draft.words} words${photo ? "" : ", no cover photo"})`,
      entityIds: [id],
    });

    publishedLists.clear();
    if (status === "published") await refreshWebsite();
    await notifyAdmin(
      status === "published" ? `New article published: ${draft.title}` : `New article draft: ${draft.title}`,
      `<p>Fixer's weekly AI article is ${status === "published" ? "live" : "ready for review"}:</p>
       <p><a href="${escapeHtml(link)}"><strong>${escapeHtml(draft.title)}</strong></a></p>
       <p>${escapeHtml(draft.excerpt)}</p>
       <p>Please give it a quick read. To change or unpublish it, open
       <a href="${escapeHtml(`${appUrl()}/admin/editarticle/${slug}`)}">Admin → Articles → Edit</a>.</p>`,
    );

    return { id, slug, title: draft.title, visibility: status, hero_image: photo?.url || null, link };
  } catch (err) {
    await ContentRun.record({ kind: "article", trigger, status: "failed", detail: err.message }).catch(() => {});
    throw err instanceof ContentError ? err : new ContentError(err.message, err.code || "FAILED");
  }
}

/* ---------------- DIY videos ---------------- */

async function findVideos({ trigger = "admin", count = videosPerRun() } = {}) {
  try {
    const by = await author();
    const recentTitles = await DiyVideo.recentTitles(60);
    const searches = await writer.planVideoSearches({ count, recentTitles });
    if (!searches.length) throw new ContentError("The AI didn't suggest any topics.", "BAD_OUTPUT");

    const picked = new Set();
    const saved = [];
    const misses = [];

    for (const { topic, query } of searches) {
      if (saved.length >= count) break;
      const candidates = await youtube.searchTutorials(query, { exclude: picked });
      const known = await DiyVideo.existingYoutubeIds(candidates.map((c) => c.id));
      const video = candidates.find((c) => !known.has(c.id) && !picked.has(c.id));
      if (!video) {
        misses.push(topic);
        continue;
      }
      picked.add(video.id);

      const notes = await writer.writeVideoNotes({ topic, video });
      const slug = await uniqueSlug(notes.title, DiyVideo.slugExists);
      const id = await DiyVideo.createDraftFromYoutube({
        title: notes.title,
        slug,
        excerpt: notes.excerpt,
        content: videoText(notes, video),
        video_url: youtube.watchUrl(video.id),
        thumbnail_url: video.thumbnail,
        category: notes.category,
        tags: notes.tags.join(", "),
        author_id: by.id,
        youtube_id: video.id,
      });
      saved.push({ id, slug, title: notes.title, youtube_id: video.id, channel: video.channel, views: video.views });
    }

    if (!saved.length) {
      throw new ContentError(
        `No suitable YouTube videos found this time${misses.length ? ` (tried: ${misses.join("; ")})` : ""}.`,
        "NOTHING_FOUND",
      );
    }

    await ContentRun.record({
      kind: "videos",
      trigger,
      status: "success",
      detail: `${saved.length} video draft(s): ${saved.map((v) => `"${v.title}"`).join(", ")}`,
      entityIds: saved.map((v) => v.id),
    });

    await notifyAdmin(
      `${saved.length} DIY video${saved.length === 1 ? "" : "s"} waiting for approval`,
      `<p>These YouTube tutorials were found for Fixer's DIY videos and saved as drafts:</p>
       <ul>${saved
         .map(
           (v) =>
             `<li><a href="https://www.youtube.com/watch?v=${escapeHtml(v.youtube_id)}">${escapeHtml(v.title)}</a> — ${escapeHtml(v.channel)}, ${v.views.toLocaleString("en-NG")} views</li>`,
         )
         .join("")}</ul>
       <p>Watch them, then publish the good ones (or delete the rest) in
       <a href="${escapeHtml(`${appUrl()}/adminvideos`)}">Admin → Videos</a>.</p>`,
    );

    return { saved };
  } catch (err) {
    await ContentRun.record({ kind: "videos", trigger, status: "failed", detail: err.message }).catch(() => {});
    throw err instanceof ContentError ? err : new ContentError(err.message, err.code || "FAILED");
  }
}

/* ---------------- the weekly run ---------------- */

/** Runs whatever is due. Never throws for one part failing; reports each part. */
async function runWeekly({ trigger = "schedule", force = false } = {}) {
  const conn = await db.getConnection();
  try {
    const [[lock]] = await conn.query("SELECT GET_LOCK('fixer_content_automation', 0) AS got");
    if (!Number(lock?.got)) return { busy: true, article: { status: "skipped", detail: "Another run is in progress." }, videos: { status: "skipped", detail: "Another run is in progress." } };

    const due = async (kind) => force || (await ContentRun.daysSinceSuccess(kind)) >= everyDays() - 1;
    const part = async (kind, fn) => {
      if (!(await due(kind))) {
        const detail = `Already done in the last ${everyDays() - 1} days.`;
        await ContentRun.record({ kind, trigger, status: "skipped", detail });
        return { status: "skipped", detail };
      }
      try {
        return { ...(await fn()), status: "success" };
      } catch (err) {
        return { status: "failed", code: err.code, detail: err.message };
      }
    };

    const article = await part("article", () => createArticle({ trigger }));
    const videos = process.env.YOUTUBE_API_KEY
      ? await part("videos", () => findVideos({ trigger }))
      : { status: "skipped", detail: "YOUTUBE_API_KEY isn't set." };
    return { article, videos };
  } finally {
    await conn.query("SELECT RELEASE_LOCK('fixer_content_automation')").catch(() => {});
    conn.release();
  }
}

/** What's set up, for the admin pages. */
function configuration() {
  return {
    ai: Boolean(process.env.GEMINI_API_KEY),
    photos: Boolean(process.env.PIXABAY_API_KEY),
    youtube: Boolean(process.env.YOUTUBE_API_KEY),
    scheduled: Boolean(process.env.CONTENT_AUTOMATION_KEY),
    article_status: articleStatus(),
    every_days: everyDays(),
    videos_per_run: videosPerRun(),
  };
}

module.exports = {
  runWeekly,
  createArticle,
  findVideos,
  configuration,
  articleHtml,
  videoText,
  uniqueSlug,
  ContentError,
};
