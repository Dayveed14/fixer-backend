// The services behind the weekly content: YouTube filtering, the AI's
// answers being checked, model fallback, and cover photos.
const mockGenerate = jest.fn();
jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn(() => ({ models: { generateContent: (...a) => mockGenerate(...a) } })),
}));
jest.mock("../../config/cloudinary", () => ({ uploader: { upload: jest.fn() } }));

const youtube = require("../../services/youtubeService");
const writer = require("../../services/contentWriter");
const photos = require("../../services/stockPhotoService");
const cloudinary = require("../../config/cloudinary");

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

let fetchMock;
beforeEach(() => {
  fetchMock = jest.spyOn(global, "fetch");
  mockGenerate.mockReset();
  process.env.YOUTUBE_API_KEY = "yt";
  process.env.GEMINI_API_KEY = "g";
  process.env.PIXABAY_API_KEY = "px";
  delete process.env.YOUTUBE_MIN_VIEWS;
});
afterEach(() => fetchMock.mockRestore());

describe("YouTube", () => {
  const video = (id, o = {}) => ({
    id,
    snippet: { title: `T ${id}`, description: "d", channelTitle: "C", thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hq.jpg` } } },
    contentDetails: { duration: "PT10M5S" },
    statistics: { viewCount: "50000", likeCount: "900" },
    status: { embeddable: true, privacyStatus: "public", madeForKids: false },
    ...o,
  });

  it("parses durations", () => {
    expect(youtube.isoDurationSeconds("PT12M3S")).toBe(723);
    expect(youtube.isoDurationSeconds("PT1H2M")).toBe(3720);
    expect(youtube.isoDurationSeconds("PT45S")).toBe(45);
    expect(youtube.isoDurationSeconds("nope")).toBe(0);
  });

  it("keeps only embeddable, public, grown-up, 3–30 minute, well-watched videos, most viewed first", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: ["a", "b", "c", "d", "e", "f", "skip"].map((id) => ({ id: { videoId: id } })) }))
      .mockResolvedValueOnce(
        json({
          items: [
            video("a"),
            video("b", { statistics: { viewCount: "900000", likeCount: "1" } }),
            video("c", { status: { embeddable: false, privacyStatus: "public" } }),
            video("d", { contentDetails: { duration: "PT1M" } }),
            video("e", { statistics: { viewCount: "300" } }),
            video("f", { status: { embeddable: true, privacyStatus: "public", madeForKids: true } }),
          ],
        }),
      );
    const out = await youtube.searchTutorials("clean laptop fan", { exclude: new Set(["skip"]) });
    expect(out.map((v) => v.id)).toEqual(["b", "a"]);
    const searchUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(searchUrl.searchParams.get("videoEmbeddable")).toBe("true");
    expect(searchUrl.searchParams.get("safeSearch")).toBe("strict");
    expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get("id")).toBe("a,b,c,d,e,f");
  });

  it("explains a quota error", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { errors: [{ reason: "quotaExceeded" }] } }, false, 403));
    await expect(youtube.searchTutorials("x")).rejects.toThrow("Today's free YouTube quota is used up");
  });

  it("needs a key", async () => {
    delete process.env.YOUTUBE_API_KEY;
    await expect(youtube.searchTutorials("x")).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  });
});

describe("AI writer", () => {
  const good = {
    title: '"Keep Your Laptop Cool in Abuja Heat"',
    excerpt: "Heat and dust slow laptops down. Here's how to keep yours cool.",
    category: "Cooking",
    tags: ["Heat", "Fans", " dust "],
    intro: "word ".repeat(120),
    sections: [1, 2, 3, 4].map((i) => ({ heading: `Part ${i}`, paragraphs: ["word ".repeat(80)], bullets: ["tip"] })),
    when_to_get_help: "If it shuts down by itself, book Fixer.",
    image_query: "laptop fan",
    image_alt: "A laptop on a desk",
  };

  it("cleans up a good answer (quotes, unknown category, tags)", () => {
    const a = writer.checkArticle(good);
    expect(a.title).toBe("Keep Your Laptop Cool in Abuja Heat");
    expect(a.category).toBe("Maintenance");
    expect(a.tags).toEqual(["heat", "fans", "dust"]);
    expect(a.words).toBeGreaterThan(400);
  });

  it("rejects a thin answer", () => {
    expect(() => writer.checkArticle({ ...good, sections: good.sections.slice(0, 2) })).toThrow(/too short or incomplete/);
    expect(() => writer.checkArticle({ ...good, intro: "short", sections: good.sections.map((s) => ({ ...s, paragraphs: ["tiny"] })) })).toThrow(
      /too short/,
    );
  });

  it("asks for JSON in a fixed shape and falls back to the second model when the first is busy", async () => {
    mockGenerate
      .mockRejectedValueOnce(Object.assign(new Error("overloaded"), { status: 503 }))
      .mockRejectedValueOnce(Object.assign(new Error("overloaded"), { status: 503 }))
      .mockResolvedValueOnce({ text: JSON.stringify(good) });
    const a = await writer.writeArticle({ recentTitles: ["Old one"] });
    expect(a.title).toBe("Keep Your Laptop Cool in Abuja Heat");
    const models = mockGenerate.mock.calls.map(([req]) => req.model);
    expect(models).toEqual(["gemini-3.8-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"]);
    const req = mockGenerate.mock.calls[2][0];
    expect(req.config.responseMimeType).toBe("application/json");
    expect(req.config.responseJsonSchema.required).toContain("sections");
    expect(req.contents).toContain("- Old one");
    expect(req.contents).toMatch(/Never invent prices/);
  }, 15000);

  it("a model that never answers is dropped for the fallback, and if both hang it says so", async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
    const hang = ({ config }) => new Promise((_, reject) => {
      config.abortSignal.addEventListener("abort", () => reject(config.abortSignal.reason));
    });
    mockGenerate.mockImplementationOnce(hang).mockResolvedValueOnce({ text: JSON.stringify(good) });
    await expect(writer.writeArticle()).resolves.toMatchObject({ title: "Keep Your Laptop Cool in Abuja Heat" });
    expect(mockGenerate.mock.calls.map(([req]) => req.model)).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);

    mockGenerate.mockReset().mockImplementation(hang);
    await expect(writer.writeArticle()).rejects.toMatchObject({ code: "TIMEOUT", message: expect.stringMatching(/took too long/) });
    expect(mockGenerate).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it("needs GEMINI_API_KEY", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(writer.writeArticle()).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
  });

  it("video plans drop empty entries", async () => {
    mockGenerate.mockResolvedValueOnce({ text: JSON.stringify({ searches: [{ topic: "Fan", query: "clean fan" }, { topic: "", query: "x" }] }) });
    expect(await writer.planVideoSearches({ count: 1 })).toEqual([{ topic: "Fan", query: "clean fan" }]);
  });
});

describe("cover photos (Pixabay → Cloudinary)", () => {
  it("copies a Pixabay photo into Cloudinary (no hotlinking) and keeps the credit", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        hits: [
          { largeImageURL: "https://pixabay.com/get/abc_1280.jpg", user: "Ada", pageURL: "https://pixabay.com/photos/laptop-1/", tags: "laptop, computer, desk, work, office" },
        ],
      }),
    );
    cloudinary.uploader.upload.mockResolvedValueOnce({ secure_url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/1.jpg" });
    const photo = await photos.coverPhoto("laptop fan cleaning that is a very long query ".repeat(4));
    expect(photo).toEqual({
      url: "https://res.cloudinary.com/x/image/upload/v1/fixer/articles/1.jpg",
      alt: "laptop, computer, desk, work",
      credit: { name: "Ada", url: "https://pixabay.com/photos/laptop-1/" },
    });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://pixabay.com/api/");
    expect(url.searchParams.get("key")).toBe("px");
    expect(url.searchParams.get("q").length).toBeLessThanOrEqual(100);
    expect(url.searchParams.get("safesearch")).toBe("true");
    expect(url.searchParams.get("image_type")).toBe("photo");
    expect(cloudinary.uploader.upload).toHaveBeenCalledWith("https://pixabay.com/get/abc_1280.jpg", expect.objectContaining({ folder: "fixer/articles" }));
  });

  it("no key, no results or an error → null (the article still goes out)", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    delete process.env.PIXABAY_API_KEY;
    expect(await photos.coverPhoto("x")).toBeNull();
    process.env.PIXABAY_API_KEY = "px";
    fetchMock.mockResolvedValueOnce(json({ hits: [] }));
    expect(await photos.coverPhoto("x")).toBeNull();
    fetchMock.mockResolvedValueOnce(json({}, false, 500));
    expect(await photos.coverPhoto("x")).toBeNull();
    console.error.mockRestore();
  });
});

describe("clear errors", () => {
  it("network trouble names the service", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(youtube.searchTutorials("x")).rejects.toThrow("Couldn't reach YouTube");
    mockGenerate.mockRejectedValue(new TypeError("fetch failed"));
    await expect(writer.writeArticle()).rejects.toMatchObject({ code: "UNREACHABLE", message: expect.stringMatching(/Couldn't reach Google Gemini/) });
  });

  it("a bad Gemini key says so", async () => {
    mockGenerate.mockRejectedValue(Object.assign(new Error("API key not valid. Please pass a valid API key."), { status: 400 }));
    await expect(writer.writeArticle()).rejects.toMatchObject({ code: "BAD_KEY" });
  });
});
