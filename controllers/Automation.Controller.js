/* ===========================
   CONTENT AUTOMATION
   POST /api/automation/weekly   (X-Automation-Key) — the weekly run, called by GitHub Actions
   GET  /api/automation/status   (admin) — what's set up + recent runs
   POST /api/automation/article  (admin) — write and publish an article now
   POST /api/automation/videos   (admin) — find video drafts now
   POST /api/automation/starter-articles (admin) — publish the ten starter guides
=========================== */
const crypto = require("crypto");
const automation = require("../services/contentAutomation");
const ContentRun = require("../models/ContentRun.model");
const starter = require("../services/starterArticles");
const publishedLists = require("../services/publishedLists");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();

/** Constant-time check of the X-Automation-Key header. */
function keyMatches(given) {
  const expected = process.env.CONTENT_AUTOMATION_KEY;
  if (!expected || !given) return false;
  return crypto.timingSafeEqual(sha(given), sha(expected));
}

const fail = (res, err) => {
  if (err instanceof automation.ContentError) {
    const status = err.code === "NOT_CONFIGURED" ? 503 : err.status || 500;
    return res.status(status).json({ code: err.code, message: err.message });
  }
  console.error(err);
  return res.status(500).json({ message: "Internal Server Error" });
};

exports.runWeekly = async (req, res) => {
  if (!process.env.CONTENT_AUTOMATION_KEY) {
    return res.status(503).json({ message: "CONTENT_AUTOMATION_KEY isn't set on the server." });
  }
  if (!keyMatches(req.get("X-Automation-Key"))) {
    return res.status(401).json({ message: "Wrong or missing automation key." });
  }
  try {
    const force = req.query.force === "1" || req.body?.force === true;
    const result = await automation.runWeekly({ trigger: "schedule", force });
    const failed = [result.article, result.videos].some((p) => p.status === "failed");
    return res.status(failed ? 207 : 200).json(result);
  } catch (err) {
    return fail(res, err);
  }
};

exports.getStatus = async (req, res) => {
  try {
    let runs = [];
    try {
      runs = await ContentRun.recent(15);
    } catch (err) {
      if (err.code !== "ER_NO_SUCH_TABLE") throw err; // before the migration
    }
    let starter_remaining = 0;
    try {
      starter_remaining = await starter.remainingCount();
    } catch (err) {
      console.error("Starter count failed:", err.message);
    }
    return res.json({ ...automation.configuration(), runs, starter_remaining });
  } catch (err) {
    return fail(res, err);
  }
};

exports.writeArticleNow = async (req, res) => {
  try {
    return res.status(201).json(await automation.createArticle({ trigger: "admin" }));
  } catch (err) {
    return fail(res, err);
  }
};

exports.findVideosNow = async (req, res) => {
  try {
    return res.status(201).json(await automation.findVideos({ trigger: "admin" }));
  } catch (err) {
    return fail(res, err);
  }
};

exports.addStarterArticles = async (req, res) => {
  try {
    // Cover photos when Pixabay is set up (the admin can say no).
    const photos = Boolean(process.env.PIXABAY_API_KEY) && req.body?.photos !== false;
    const { added, skipped } = await starter.seedStarterArticles({ photos, log: () => {} });
    publishedLists.clear();
    return res.status(added.length ? 201 : 200).json({ added: added.length, skipped: skipped.length, photos });
  } catch (err) {
    if (/No admin account/.test(err.message)) return res.status(409).json({ code: "NO_AUTHOR", message: err.message });
    return fail(res, err);
  }
};
