const express = require("express");
const rateLimit = require("express-rate-limit");
const { verifyToken, authorize } = require("../middleware/auth");
const automation = require("../controllers/Automation.Controller");

const router = express.Router();

// Each run calls paid-if-abused APIs (Gemini, YouTube quota): keep it rare.
const runLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.CONTENT_RATE_LIMIT) || 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many content runs. Try again in a little while." },
});

// Weekly run (GitHub Actions). Protected by the X-Automation-Key header.
router.post("/weekly", runLimiter, automation.runWeekly);

// Admin: status and "do it now".
router.get("/status", verifyToken, authorize("admin"), automation.getStatus);
router.post("/article", verifyToken, authorize("admin"), runLimiter, automation.writeArticleNow);
router.post("/videos", verifyToken, authorize("admin"), runLimiter, automation.findVideosNow);
router.post("/starter-articles", verifyToken, authorize("admin"), runLimiter, automation.addStarterArticles);

module.exports = router;
