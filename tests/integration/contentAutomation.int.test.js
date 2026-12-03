// Weekly content against the real database (AI, Pixabay and YouTube mocked).
jest.mock("../../services/paystackService");
jest.mock("../../services/mailService");
jest.mock("../../services/meshCentralService");
jest.mock("../../services/gemini");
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

const request = require("supertest");
const app = require("../../app");
const writer = require("../../services/contentWriter");
const { coverPhoto } = require("../../services/stockPhotoService");
const youtube = require("../../services/youtubeService");
const { db, resetData, createUser, auth } = require("./helpers");

const KEY = "integration-automation-key";
const weekly = (q = "") => request(app).post(`/api/automation/weekly${q}`).set("X-Automation-Key", KEY).send({});

let admin;
beforeEach(async () => {
  await resetData();
  process.env.CONTENT_AUTOMATION_KEY = KEY;
  process.env.YOUTUBE_API_KEY = "yt";
  admin = await createUser({ role: "admin", first_name: "Fixer", last_name: "Team" });
  writer.writeArticle.mockResolvedValue({
    title: "Stop Your Phone Running Out of Storage",
    excerpt: "Clear space without losing photos.",
    category: "Software",
    tags: ["storage", "phone"],
    intro: "Full storage slows phones down.",
    sections: [
      { heading: "Check what's using space", paragraphs: ["Open Settings."], bullets: ["Apps", "Photos"] },
      { heading: "Back up photos", paragraphs: ["Use Google Photos."], bullets: [] },
      { heading: "Clear WhatsApp media", paragraphs: ["It adds up."], bullets: [] },
    ],
    when_to_get_help: "If it's still full, Fixer can help.",
    image_query: "phone storage",
    image_alt: "A phone",
    words: 800,
  });
  writer.planVideoSearches.mockResolvedValue([
    { topic: "Clean a laptop fan", query: "clean laptop fan" },
    { topic: "Reset Windows", query: "reset windows 11" },
  ]);
  writer.writeVideoNotes.mockImplementation(async ({ video }) => ({
    title: `Guide: ${video.title}`,
    excerpt: "A short guide.",
    category: "Maintenance",
    tags: ["diy"],
    before_you_start: ["Unplug"],
    steps: ["One", "Two", "Three"],
    when_to_get_help: "Ask Fixer.",
  }));
  youtube.searchTutorials.mockImplementation(async (q) => [
    { id: q.includes("fan") ? "fanVideo001" : "winVideo001", title: q, description: "", channel: "Ch", thumbnail: "https://i.ytimg.com/vi/x/hq.jpg", seconds: 500, views: 90000, likes: 10 },
  ]);
  coverPhoto.mockResolvedValue({ url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/c.jpg", alt: "phone", credit: { name: "Ada", url: "https://pixabay.com/photos/laptop-9/" } });
});
afterAll(() => db.end());

it("publishes the article for everyone and keeps videos as drafts, once a week", async () => {
  const res = await weekly();
  expect(res.status).toBe(200);
  expect(res.body.article.status).toBe("success");
  expect(res.body.videos.saved).toHaveLength(2);

  // The article is live on the public blog, under the admin's name.
  const list = await request(app).get("/api/articles/published");
  expect(list.status).toBe(200);
  const items = Array.isArray(list.body) ? list.body : list.body.data || list.body.articles;
  expect(items.map((a) => a.slug)).toContain("stop-your-phone-running-out-of-storage");
  const one = await request(app).get("/api/articles/stop-your-phone-running-out-of-storage");
  expect(one.status).toBe(200);
  expect(one.body.author).toBe("Fixer Team");
  expect(one.body.content).toContain("<h2>Back up photos</h2>");

  const [[row]] = await db.query("SELECT source, status FROM articles");
  expect(row).toEqual({ source: "ai", status: "published" });

  // Videos: drafts, not public yet.
  const [videos] = await db.query("SELECT source, status, youtube_id, video_url FROM diy_videos ORDER BY id");
  expect(videos).toEqual([
    { source: "ai", status: "draft", youtube_id: "fanVideo001", video_url: "https://www.youtube.com/watch?v=fanVideo001" },
    { source: "ai", status: "draft", youtube_id: "winVideo001", video_url: "https://www.youtube.com/watch?v=winVideo001" },
  ]);

  // Second trigger the same week: nothing new.
  const again = await weekly();
  expect(again.body.article.status).toBe("skipped");
  expect(again.body.videos.status).toBe("skipped");
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM articles");
  expect(Number(n)).toBe(1);

  // The admin sees the history.
  const status = await request(app).get("/api/automation/status").set("Authorization", auth(admin));
  expect(status.body.runs.map((r) => `${r.kind}:${r.status}`)).toEqual(
    expect.arrayContaining(["article:success", "videos:success", "article:skipped", "videos:skipped"]),
  );
});

it("forced runs don't duplicate a YouTube video or a slug", async () => {
  await weekly();
  const second = await weekly("?force=1");
  expect(second.body.article.slug).toBe("stop-your-phone-running-out-of-storage-2");
  expect(second.body.videos.status).toBe("failed"); // same two videos only → nothing new to add
  const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM diy_videos");
  expect(Number(n)).toBe(2);
});

it("the same YouTube id can't be stored twice (database rule)", async () => {
  await weekly();
  await expect(
    db.query("INSERT INTO diy_videos (title, slug, youtube_id, source) VALUES ('x', 'x-dup', 'fanVideo001', 'ai')"),
  ).rejects.toMatchObject({ code: "ER_DUP_ENTRY" });
});
