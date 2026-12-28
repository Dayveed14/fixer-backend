/* ===========================
   CONTENT WRITER (Google Gemini, free tier)
   Writes Fixer's weekly article and the notes for DIY videos found on
   YouTube. Uses the same GEMINI_API_KEY as FixBot. Answers are JSON in
   a fixed shape (responseJsonSchema), checked again before use.

   Models: CONTENT_AI_MODEL (default gemini-3.8-flash), falling back to
   CONTENT_AI_FALLBACK_MODEL (default gemini-3.5-flash-lite). Both are on
   Gemini's free tier; on the free tier Google may use prompts to improve
   its products, which is fine for public blog content.
=========================== */
const { GoogleGenAI } = require("@google/genai");

const CATEGORIES = ["Hardware", "Software", "Networking", "Security", "Maintenance"];

let client = null;
const ai = () => (client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }));

const models = () => [
  process.env.CONTENT_AI_MODEL || "gemini-3.8-flash",
  process.env.CONTENT_AI_FALLBACK_MODEL || "gemini-3.5-flash-lite",
];

// Longest we wait for each model, retries included. Without a limit, one
// stuck reply holds up the whole weekly run until GitHub gives up on it.
const MODEL_TIMEOUTS_MS = [75000, 45000]; // main, fallback

const FIXER = `Fixer is a computer and phone repair service in Abuja, Nigeria.
It has no shop, office or workshop that customers can visit, so never tell readers to come to one: Fixer helps remotely or collects the device.
Customers can book a voice, video or remote-desktop session, book a home or office visit in Abuja, or have a device collected for repair, on fixerng.app.
Readers are everyday Nigerian laptop, desktop and phone users and small-business owners.`;

const SAFETY = `Safety rules (never break them):
- Never tell readers to open power supplies, swollen or damaged batteries, or anything mains-powered while plugged in.
- For anything risky (opening a laptop, BIOS flashing, data recovery from a failing drive, liquid damage), say clearly that a technician should do it.
- Never invent prices, statistics, studies, quotes, product model numbers you are unsure of, or Fixer services not listed above.
- No medical, legal or financial advice. No brand bashing.`;

/** Asks Gemini for JSON matching `schema`. Tries the main model, then the fallback. */
async function generateJson(prompt, schema, { temperature = 0.8 } = {}) {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error("GEMINI_API_KEY isn't set, so the AI writer can't run.");
    err.code = "NOT_CONFIGURED";
    throw err;
  }
  let lastError;
  for (const [i, model] of models().entries()) {
    const abortSignal = AbortSignal.timeout(MODEL_TIMEOUTS_MS[i]);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await ai().models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: "application/json", responseJsonSchema: schema, temperature, abortSignal },
        });
        return JSON.parse(String(response.text || "").trim());
      } catch (err) {
        lastError = err;
        console.warn(`Content AI: ${model} failed (${err.message}).`);
        if (abortSignal.aborted) break; // out of time: on to the next model
        const busy = [429, 500, 503].includes(err.status || err.code) || /unavailable|overloaded|high demand/i.test(err.message || "");
        if (!busy) break; // a bad request won't get better by retrying this model
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }
  throw friendlyError(lastError);
}

/** Network failures say which service couldn't be reached. */
function friendlyError(err) {
  if (err && ["AbortError", "TimeoutError"].includes(err.name)) {
    const e = new Error("Google Gemini took too long to answer. Try again in a little while.");
    e.code = "TIMEOUT";
    return e;
  }
  if (err && (err.message === "fetch failed" || /ENOTFOUND|ECONNRESET|ETIMEDOUT|network/i.test(err.message || ""))) {
    const e = new Error("Couldn't reach Google Gemini. Check the server's internet connection and try again.");
    e.code = "UNREACHABLE";
    return e;
  }
  if (err && /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(err.message || "")) {
    const e = new Error("Google rejected GEMINI_API_KEY. Check the key in Google AI Studio and on Render.");
    e.code = "BAD_KEY";
    return e;
  }
  return err;
}

/* ---------------- Articles ---------------- */

const SECTION = {
  type: "object",
  properties: {
    heading: { type: "string" },
    paragraphs: { type: "array", items: { type: "string" } },
    bullets: { type: "array", items: { type: "string" } },
  },
  required: ["heading", "paragraphs"],
};

const ARTICLE_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Under 80 characters, specific and useful, no clickbait" },
    excerpt: { type: "string", description: "1–2 sentences, under 220 characters, for the article list and search results" },
    category: { type: "string", enum: CATEGORIES },
    tags: { type: "array", items: { type: "string" }, description: "3–6 short lowercase tags" },
    intro: { type: "string", description: "Opening paragraph" },
    sections: { type: "array", items: SECTION, description: "4–6 sections" },
    when_to_get_help: { type: "string", description: "A short paragraph on when to stop and get a technician, mentioning Fixer naturally" },
    image_query: { type: "string", description: "2–4 plain English words to search a stock photo site for the cover image, e.g. 'laptop keyboard cleaning'" },
    image_alt: { type: "string", description: "Alt text for that cover photo, under 120 characters" },
  },
  required: ["title", "excerpt", "category", "tags", "intro", "sections", "when_to_get_help", "image_query", "image_alt"],
};

/**
 * Writes one new practical article. `recentTitles` keeps it off topics
 * already covered.
 */
async function writeArticle({ recentTitles = [], month = new Date() } = {}) {
  const monthName = month.toLocaleString("en-GB", { month: "long", timeZone: "Africa/Lagos" });
  const prompt = `You write the weekly blog article for Fixer.
${FIXER}

Write ONE new, practical, accurate article (700–1000 words in total) that helps readers prevent, recognise or fix a common computer or phone problem themselves.
Pick a topic that is useful in Nigeria right now (it's ${monthName}): e.g. power surges and NEPA outages, heat and dust, slow laptops, phone storage, Wi-Fi and data costs, scams and security, backups, buying used devices.
Do NOT repeat or closely overlap any of these existing titles:
${recentTitles.length ? recentTitles.map((t) => `- ${t}`).join("\n") : "- (none yet)"}

Style: plain British/Nigerian English, friendly and direct, short paragraphs, concrete steps. No markdown, no emojis, no HTML: plain text in the JSON fields only. Bullets are short (one line each).
${SAFETY}`;

  return checkArticle(await generateJson(prompt, ARTICLE_SCHEMA));
}

const clean = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Validates and trims the AI's article; throws if it's not usable. */
function checkArticle(raw) {
  const a = {
    title: clean(raw?.title, 120).replace(/^["']|["']$/g, ""),
    excerpt: clean(raw?.excerpt, 300),
    category: CATEGORIES.includes(raw?.category) ? raw.category : "Maintenance",
    tags: (Array.isArray(raw?.tags) ? raw.tags : []).map((t) => clean(t, 30).toLowerCase()).filter(Boolean).slice(0, 6),
    intro: clean(raw?.intro, 2000),
    sections: (Array.isArray(raw?.sections) ? raw.sections : [])
      .map((s) => ({
        heading: clean(s?.heading, 120),
        paragraphs: (Array.isArray(s?.paragraphs) ? s.paragraphs : []).map((p) => clean(p, 2000)).filter(Boolean),
        bullets: (Array.isArray(s?.bullets) ? s.bullets : []).map((b) => clean(b, 300)).filter(Boolean).slice(0, 10),
      }))
      .filter((s) => s.heading && (s.paragraphs.length || s.bullets.length))
      .slice(0, 8),
    when_to_get_help: clean(raw?.when_to_get_help, 1500),
    image_query: clean(raw?.image_query, 60),
    image_alt: clean(raw?.image_alt, 200),
  };
  const words = [a.intro, a.when_to_get_help, ...a.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.bullets])]
    .join(" ")
    .split(/\s+/).length;
  if (a.title.length < 10 || !a.excerpt || !a.intro || a.sections.length < 3 || words < 400) {
    const err = new Error(`The AI's article was too short or incomplete (${a.sections.length} sections, ${words} words).`);
    err.code = "BAD_OUTPUT";
    throw err;
  }
  return { ...a, words };
}

/* ---------------- DIY videos ---------------- */

const SEARCH_PLAN_SCHEMA = {
  type: "object",
  properties: {
    searches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          topic: { type: "string", description: "The repair or maintenance task, e.g. 'Clean a laptop fan'" },
          query: { type: "string", description: "A YouTube search query that finds a good step-by-step tutorial for it" },
        },
        required: ["topic", "query"],
      },
    },
  },
  required: ["searches"],
};

/** Picks `count` DIY topics to find YouTube tutorials for. */
async function planVideoSearches({ count = 2, recentTitles = [] } = {}) {
  const prompt = `You help choose DIY tutorial videos for Fixer's website.
${FIXER}

Suggest ${count + 2} different, safe, beginner-friendly computer or phone maintenance/repair tasks that ordinary users can do themselves (software fixes, cleaning, settings, backups, simple part swaps like RAM or SSD on desktops).
For each, write a YouTube search query that finds a clear English step-by-step tutorial.
Avoid these topics we already have:
${recentTitles.length ? recentTitles.map((t) => `- ${t}`).join("\n") : "- (none yet)"}
${SAFETY}`;
  const raw = await generateJson(prompt, SEARCH_PLAN_SCHEMA, { temperature: 0.9 });
  return (Array.isArray(raw?.searches) ? raw.searches : [])
    .map((s) => ({ topic: clean(s?.topic, 120), query: clean(s?.query, 100) }))
    .filter((s) => s.topic && s.query);
}

const VIDEO_NOTES_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Our title for the video, under 80 characters" },
    excerpt: { type: "string", description: "1–2 sentences for the video list, under 220 characters" },
    category: { type: "string", enum: CATEGORIES },
    tags: { type: "array", items: { type: "string" } },
    before_you_start: { type: "array", items: { type: "string" }, description: "What you need and safety checks" },
    steps: { type: "array", items: { type: "string" }, description: "The main steps, in order, one line each" },
    when_to_get_help: { type: "string" },
  },
  required: ["title", "excerpt", "category", "tags", "before_you_start", "steps", "when_to_get_help"],
};

/**
 * Writes Fixer's notes for a YouTube tutorial, from its title and
 * description (the AI doesn't watch the video, so the notes stay general
 * and point viewers to the video for detail).
 */
async function writeVideoNotes({ topic, video }) {
  const prompt = `Write Fixer's notes to go with a YouTube tutorial on our DIY videos page.
${FIXER}

Topic: ${topic}
Video title: ${video.title}
Channel: ${video.channel}
Video description (may be incomplete):
${String(video.description || "").slice(0, 1500)}

You have NOT watched the video. Write general, correct guidance for the topic that fits a video like this; don't claim what the video shows beyond its title/description.
Plain text only (no markdown, emojis or HTML). Steps are short, one line each, 4–10 of them.
${SAFETY}`;
  const raw = await generateJson(prompt, VIDEO_NOTES_SCHEMA, { temperature: 0.5 });
  const notes = {
    title: clean(raw?.title, 120) || clean(video.title, 120),
    excerpt: clean(raw?.excerpt, 300),
    category: CATEGORIES.includes(raw?.category) ? raw.category : "Maintenance",
    tags: (Array.isArray(raw?.tags) ? raw.tags : []).map((t) => clean(t, 30).toLowerCase()).filter(Boolean).slice(0, 6),
    before_you_start: (raw?.before_you_start || []).map((b) => clean(b, 300)).filter(Boolean).slice(0, 8),
    steps: (raw?.steps || []).map((b) => clean(b, 300)).filter(Boolean).slice(0, 12),
    when_to_get_help: clean(raw?.when_to_get_help, 1000),
  };
  if (!notes.excerpt || notes.steps.length < 3) {
    const err = new Error("The AI's video notes were incomplete.");
    err.code = "BAD_OUTPUT";
    throw err;
  }
  return notes;
}

module.exports = { writeArticle, checkArticle, planVideoSearches, writeVideoNotes, CATEGORIES };
