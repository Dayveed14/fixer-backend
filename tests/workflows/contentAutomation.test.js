// Weekly AI article + YouTube video drafts, with the AI, Pixabay and
// YouTube mocked. Real-database checks are in
// tests/integration/contentAutomation.int.test.js.
jest.mock("../../services/contentWriter", () => ({
  ...jest.requireActual("../../services/contentWriter"),
  writeArticle: jest.fn(),
  planVideoSearches: jest.fn(),
  writeVideoNotes: jest.fn(),
}));
jest.mock("../../services/stockPhotoService");
jest.mock("../../services/youtubeService", () => ({
  ...jest.requireActual("../../services/youtubeService"),
  searchTutorials: jest.fn(),
}));

const { app, db, authHeader } = require("../helpers/testApp");
const request = require("supertest");
const { routeQueries, callsMatching } = require("../helpers/sqlRouter");
const writer = require("../../services/contentWriter");
const { coverPhoto } = require("../../services/stockPhotoService");
const youtube = require("../../services/youtubeService");
const sendMail = require("../../services/mailService");
const { articleHtml, videoText } = require("../../services/contentAutomation");

const KEY = "test-automation-key-123";
const admin = () => authHeader({ id: 1, role: "admin" });
const weekly = (key = KEY) => request(app).post("/api/automation/weekly").set("X-Automation-Key", key).send({});

const article = (o = {}) => ({
  title: "Protect Your Laptop From Power Surges",
  excerpt: "Simple habits that keep NEPA surges from killing your charger and motherboard.",
  category: "Hardware",
  tags: ["power", "surge", "laptop"],
  intro: "Power in Abuja can be unpredictable <script>alert(1)</script>.",
  sections: [
    { heading: "Why surges hurt", paragraphs: ["Spikes stress the charger."], bullets: [] },
    { heading: "Use a stabiliser", paragraphs: ["A good one helps."], bullets: ["Check the rating", "Avoid cheap strips"] },
    { heading: "Unplug in storms", paragraphs: ["Lightning travels."], bullets: [] },
  ],
  when_to_get_help: "If the laptop won't power on, book a Fixer technician.",
  image_query: "laptop power surge",
  image_alt: "Laptop charger plugged into a wall socket",
  words: 820,
  ...o,
});

const ytVideo = (id, o = {}) => ({
  id,
  title: `How to clean a laptop fan ${id}`,
  description: "Step by step",
  channel: "TechFix",
  thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  seconds: 600,
  views: 150000,
  likes: 3000,
  ...o,
});

const notes = {
  title: "Clean a Dusty Laptop Fan",
  excerpt: "Stop overheating with a safe fan clean.",
  category: "Maintenance",
  tags: ["fan", "overheating"],
  before_you_start: ["Shut down and unplug", "Compressed air"],
  steps: ["Turn the laptop over", "Find the vents", "Short bursts of air"],
  when_to_get_help: "If it still overheats, book a technician.",
};

/** A database where nothing has run yet. Collects inserts. */
function freshDb({ lastArticleHours = null, lastVideosHours = null, existingIds = [] } = {}) {
  routeQueries(db.query, [
    [/FROM users WHERE role = 'admin'/, [[{ id: 1, first_name: "Admin", email: "admin@fixerng.app" }]]],
    [/SELECT title FROM articles/, [[{ title: "Old article" }]]],
    [/SELECT title FROM diy_videos/, [[]]],
    [/SELECT id FROM articles WHERE slug/, [[]]],
    [/SELECT id FROM diy_videos WHERE slug/, [[]]],
    [/SELECT youtube_id FROM diy_videos/, [existingIds.map((youtube_id) => ({ youtube_id }))]],
    [/INSERT INTO articles/, [{ insertId: 91 }]],
    [/INSERT INTO diy_videos/, (() => { let id = 40; return () => [{ insertId: (id += 1) }]; })()],
    [/TIMESTAMPDIFF.*content_runs/s, (sql, [kind]) => [[{ hours: kind === "article" ? lastArticleHours : lastVideosHours }]]],
    [/INSERT INTO content_runs/, [{ insertId: 1 }]],
  ]);
  db.mockConnection.query.mockImplementation(async (sql) => (/GET_LOCK/.test(sql) ? [[{ got: 1 }]] : [[]]));
}

beforeEach(() => {
  db.__reset();
  jest.clearAllMocks();
  process.env.CONTENT_AUTOMATION_KEY = KEY;
  process.env.YOUTUBE_API_KEY = "yt-test";
  process.env.ADMIN_EMAIL = "admin@fixerng.app";
  delete process.env.CONTENT_ARTICLE_STATUS;
  delete process.env.VERCEL_DEPLOY_HOOK_URL;
  writer.writeArticle.mockResolvedValue(article());
  writer.planVideoSearches.mockResolvedValue([
    { topic: "Clean a laptop fan", query: "clean laptop fan" },
    { topic: "Free up phone storage", query: "free up android storage" },
    { topic: "Back up Windows", query: "windows backup" },
  ]);
  writer.writeVideoNotes.mockResolvedValue(notes);
  youtube.searchTutorials.mockImplementation(async (q) => (q.includes("fan") ? [ytVideo("aaaaaaaaaaa")] : [ytVideo("bbbbbbbbbbb")]));
  coverPhoto.mockResolvedValue({ url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/p.jpg", alt: "a laptop", credit: { name: "Jane Doe", url: "https://pixabay.com/photos/laptop-123/" } });
});

describe("POST /api/automation/weekly (GitHub Actions)", () => {
  it("is refused without the right key, and off when no key is configured", async () => {
    expect((await weekly("wrong")).status).toBe(401);
    expect((await request(app).post("/api/automation/weekly").send({})).status).toBe(401);
    delete process.env.CONTENT_AUTOMATION_KEY;
    expect((await weekly()).status).toBe(503);
    expect(writer.writeArticle).not.toHaveBeenCalled();
  });

  it("publishes the article and saves video drafts", async () => {
    freshDb();
    const res = await weekly();
    expect(res.status).toBe(200);
    expect(res.body.article).toMatchObject({ status: "success", id: 91, visibility: "published" });
    expect(res.body.article.link).toBe("https://fixerng.app/userarticle/protect-your-laptop-from-power-surges");
    expect(res.body.videos.saved).toHaveLength(2);

    const [[, a]] = callsMatching(db.query, /INSERT INTO articles/);
    // title, slug, excerpt, content, hero_image, image_alt, category, tags, status, author_id
    expect(a[0]).toBe("Protect Your Laptop From Power Surges");
    expect(a[1]).toBe("protect-your-laptop-from-power-surges");
    expect(a[3]).toContain("<h2>Use a stabiliser</h2>");
    expect(a[3]).toContain("&lt;script&gt;"); // AI text is escaped
    expect(a[3]).not.toContain("<script>");
    expect(a[3]).toContain("Jane Doe on Pixabay");
    expect(a[4]).toMatch(/^https:\/\/res\.cloudinary\.com\//);
    expect(a[7]).toBe("power, surge, laptop");
    expect(a[8]).toBe("published");
    expect(a[9]).toBe(1);

    const videos = callsMatching(db.query, /INSERT INTO diy_videos/);
    expect(videos).toHaveLength(2);
    const [, v] = videos[0];
    expect(v[4]).toBe("https://www.youtube.com/watch?v=aaaaaaaaaaa");
    expect(v[9]).toBe("aaaaaaaaaaa");
    expect(videos[0][0]).toMatch(/'draft', \?, 'ai', \?/);

    const subjects = sendMail.mock.calls.map(([m]) => m.subject);
    expect(subjects).toContain("New article published: Protect Your Laptop From Power Surges");
    expect(subjects).toContain("2 DIY videos waiting for approval");
    expect(db.mockConnection.query).toHaveBeenCalledWith("SELECT RELEASE_LOCK('fixer_content_automation')");
    expect(db.mockConnection.release).toHaveBeenCalled();
  });

  it("does nothing new if this week's content is already done", async () => {
    freshDb({ lastArticleHours: 30, lastVideosHours: 30 });
    const res = await weekly();
    expect(res.status).toBe(200);
    expect(res.body.article.status).toBe("skipped");
    expect(res.body.videos.status).toBe("skipped");
    expect(writer.writeArticle).not.toHaveBeenCalled();
  });

  it("?force=1 runs anyway", async () => {
    freshDb({ lastArticleHours: 30, lastVideosHours: 30 });
    const res = await request(app).post("/api/automation/weekly?force=1").set("X-Automation-Key", KEY).send({});
    expect(res.body.article.status).toBe("success");
  });

  it("one part failing doesn't stop the other (207)", async () => {
    freshDb();
    writer.writeArticle.mockRejectedValue(Object.assign(new Error("quota exceeded"), { status: 429 }));
    const res = await weekly();
    expect(res.status).toBe(207);
    expect(res.body.article).toMatchObject({ status: "failed", detail: "quota exceeded" });
    expect(res.body.videos.status).toBe("success");
    const failed = callsMatching(db.query, /INSERT INTO content_runs/).find(([, p]) => p[2] === "failed");
    expect(failed[1][0]).toBe("article");
  });

  it("skips videos when YouTube isn't set up", async () => {
    freshDb();
    delete process.env.YOUTUBE_API_KEY;
    const res = await weekly();
    expect(res.body.videos).toEqual({ status: "skipped", detail: "YOUTUBE_API_KEY isn't set." });
  });

  it("never adds a YouTube video that's already on the site", async () => {
    freshDb({ existingIds: ["aaaaaaaaaaa"] });
    youtube.searchTutorials.mockResolvedValue([ytVideo("aaaaaaaaaaa")]);
    const res = await weekly();
    expect(res.body.videos.status).toBe("failed");
    expect(res.body.videos.detail).toMatch(/No suitable YouTube videos/);
    expect(callsMatching(db.query, /INSERT INTO diy_videos/)).toHaveLength(0);
  });

  it("another run in progress: skips everything", async () => {
    freshDb();
    db.mockConnection.query.mockImplementation(async (sql) => (/GET_LOCK/.test(sql) ? [[{ got: 0 }]] : [[]]));
    const res = await weekly();
    expect(res.body.busy).toBe(true);
    expect(writer.writeArticle).not.toHaveBeenCalled();
  });

  it("CONTENT_ARTICLE_STATUS=draft keeps the article for review", async () => {
    freshDb();
    process.env.CONTENT_ARTICLE_STATUS = "draft";
    const res = await weekly();
    expect(res.body.article.status).toBe("success");
    expect(callsMatching(db.query, /INSERT INTO articles/)[0][1][8]).toBe("draft");
    expect(sendMail.mock.calls.map(([m]) => m.subject)).toContain("New article draft: Protect Your Laptop From Power Surges");
  });

  it("publishes without a cover photo if Pixabay fails", async () => {
    freshDb();
    coverPhoto.mockResolvedValue(null);
    const res = await weekly();
    expect(res.body.article.hero_image).toBeNull();
    expect(callsMatching(db.query, /INSERT INTO articles/)[0][1][3]).not.toContain("Pixabay");
  });

  it("uses a new slug if the title is taken", async () => {
    freshDb();
    db.query.mockImplementation(
      ((orig) => async (sql, params) =>
        /SELECT id FROM articles WHERE slug/.test(sql) && params[0] === "protect-your-laptop-from-power-surges" ? [[{ id: 3 }]] : orig(sql, params))(
        db.query.getMockImplementation(),
      ),
    );
    const res = await weekly();
    expect(res.body.article.slug).toBe("protect-your-laptop-from-power-surges-2");
  });
});

describe("admin: status and run now", () => {
  it("status shows what's set up and recent runs", async () => {
    routeQueries(db.query, [[/FROM content_runs/, [[{ id: 1, kind: "article", status: "success", detail: "Published" }]]]]);
    process.env.GEMINI_API_KEY = "g";
    const res = await request(app).get("/api/automation/status").set("Authorization", admin());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ai: true, youtube: true, scheduled: true, article_status: "published", every_days: 7 });
    expect(res.body.runs).toHaveLength(1);
  });

  it("status works before the migration", async () => {
    db.query.mockRejectedValue(Object.assign(new Error("no table"), { code: "ER_NO_SUCH_TABLE" }));
    const res = await request(app).get("/api/automation/status").set("Authorization", admin());
    expect(res.status).toBe(200);
    expect(res.body.runs).toEqual([]);
  });

  it("write an article now", async () => {
    freshDb({ lastArticleHours: 1 }); // "now" ignores the weekly limit
    const res = await request(app).post("/api/automation/article").set("Authorization", admin()).set("X-Fixer-Client", "web");
    expect(res.status).toBe(201);
    expect(res.body.title).toBe("Protect Your Laptop From Power Surges");
  });

  it("find videos now", async () => {
    freshDb();
    const res = await request(app).post("/api/automation/videos").set("Authorization", admin()).set("X-Fixer-Client", "web");
    expect(res.status).toBe(201);
    expect(res.body.saved).toHaveLength(2);
  });

  it("AI not configured → 503 with a clear message", async () => {
    freshDb();
    writer.writeArticle.mockRejectedValue(Object.assign(new Error("GEMINI_API_KEY isn't set, so the AI writer can't run."), { code: "NOT_CONFIGURED" }));
    const res = await request(app).post("/api/automation/article").set("Authorization", admin()).set("X-Fixer-Client", "web");
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/GEMINI_API_KEY/);
  });

  it("no admin account → 409", async () => {
    routeQueries(db.query, [[/INSERT INTO content_runs/, [{}]]]);
    const res = await request(app).post("/api/automation/article").set("Authorization", admin()).set("X-Fixer-Client", "web");
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("NO_AUTHOR");
  });

  it.each(["user", "technician"])("%s can't use it", async (role) => {
    const auth = authHeader({ id: 5, role });
    expect((await request(app).get("/api/automation/status").set("Authorization", auth)).status).toBe(403);
    expect((await request(app).post("/api/automation/article").set("Authorization", auth).set("X-Fixer-Client", "web")).status).toBe(403);
  });
});

describe("rendering", () => {
  it("article HTML only has our tags; Pixabay credit only for Pixabay links", () => {
    const html = articleHtml(article({ sections: [{ heading: "<b>x</b>", paragraphs: ["a & b"], bullets: ['"q"'] }] }), {
      name: "Evil",
      url: "javascript:alert(1)",
    });
    expect(html).toContain("<h2>&lt;b&gt;x&lt;/b&gt;</h2>");
    expect(html).toContain("<p>a &amp; b</p>");
    expect(html).toContain("<li>&quot;q&quot;</li>");
    expect(html).not.toContain("javascript:");
  });

  it("video notes are plain text with numbered steps and the source", () => {
    const text = videoText(notes, ytVideo("aaaaaaaaaaa"));
    expect(text).toContain("Steps\n1. Turn the laptop over\n2. Find the vents");
    expect(text).toContain("• Shut down and unplug");
    expect(text).toMatch(/Video: "How to clean a laptop fan aaaaaaaaaaa" by TechFix on YouTube\.$/);
  });
});
