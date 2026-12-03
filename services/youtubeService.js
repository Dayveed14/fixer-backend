/* ===========================
   YOUTUBE (Data API v3, free quota)
   Finds good DIY repair tutorials to suggest for Fixer's video section.
   Needs YOUTUBE_API_KEY (Google Cloud → APIs → YouTube Data API v3 →
   create an API key; free, 10,000 units a day). One weekly run uses
   ~200–400 units.

   A video qualifies if it: can be embedded on other sites, isn't made
   for kids, is 3–30 minutes long, and has at least
   YOUTUBE_MIN_VIEWS views (default 20,000). Best = most views, with
   likes as a tie-breaker.
=========================== */

const API = "https://www.googleapis.com/youtube/v3";

const minViews = () => {
  const n = Number(process.env.YOUTUBE_MIN_VIEWS);
  return Number.isFinite(n) && n >= 0 ? n : 20000;
};

async function call(path, params) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    const err = new Error("YOUTUBE_API_KEY isn't set, so videos can't be searched.");
    err.code = "NOT_CONFIGURED";
    throw err;
  }
  let res;
  try {
    res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key })}`, {
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Couldn't reach YouTube. Check the server's internet connection and try again.");
  }
  if (!res.ok) {
    let reason = "";
    try {
      reason = (await res.json())?.error?.errors?.[0]?.reason || "";
    } catch {
      /* ignore */
    }
    if (reason === "quotaExceeded") throw new Error("Today's free YouTube quota is used up. It resets at midnight Pacific time (9am Lagos).");
    if (/keyInvalid|API_KEY_INVALID/.test(reason)) throw new Error("YouTube rejected YOUTUBE_API_KEY. Check the key in Google Cloud and on Render.");
    throw new Error(`YouTube ${path} failed (${res.status}${reason ? `: ${reason}` : ""})`);
  }
  return res.json();
}

/** "PT12M3S" → 723 seconds. */
function isoDurationSeconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ""));
  if (!m) return 0;
  const [, d = 0, h = 0, min = 0, s = 0] = m.map((x) => Number(x || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

/** Candidates for a search, best first, already filtered. */
async function searchTutorials(query, { exclude = new Set() } = {}) {
  const search = await call("search", {
    part: "snippet",
    q: query,
    type: "video",
    maxResults: "15",
    relevanceLanguage: "en",
    safeSearch: "strict",
    videoEmbeddable: "true",
    videoSyndicated: "true",
    videoDuration: "medium", // 4–20 minutes
  });
  const ids = (search.items || []).map((i) => i.id?.videoId).filter((id) => id && !exclude.has(id));
  if (!ids.length) return [];

  const details = await call("videos", {
    part: "snippet,contentDetails,statistics,status",
    id: ids.join(","),
  });

  return (details.items || [])
    .map((v) => ({
      id: v.id,
      title: v.snippet?.title || "",
      description: v.snippet?.description || "",
      channel: v.snippet?.channelTitle || "",
      published_at: v.snippet?.publishedAt,
      thumbnail:
        v.snippet?.thumbnails?.maxres?.url ||
        v.snippet?.thumbnails?.high?.url ||
        `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      seconds: isoDurationSeconds(v.contentDetails?.duration),
      views: Number(v.statistics?.viewCount || 0),
      likes: Number(v.statistics?.likeCount || 0),
      embeddable: v.status?.embeddable !== false,
      public: v.status?.privacyStatus === "public",
      forKids: Boolean(v.status?.madeForKids),
    }))
    .filter((v) => v.embeddable && v.public && !v.forKids && v.seconds >= 180 && v.seconds <= 1800 && v.views >= minViews())
    .sort((a, b) => b.views - a.views || b.likes - a.likes);
}

const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

module.exports = { searchTutorials, isoDurationSeconds, watchUrl };
