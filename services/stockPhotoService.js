/* ===========================
   STOCK PHOTOS (Pixabay, free)
   Finds a cover photo for an AI article and copies it into Cloudinary
   (fixer/articles). Copying isn't optional: Pixabay doesn't allow
   permanent hotlinking of its image URLs, so images must be stored on
   our side. Needs PIXABAY_API_KEY (free: sign up at pixabay.com, the key
   is shown on pixabay.com/api/docs). Without it, articles are published
   without a cover photo (the site shows its default).
   Pixabay images need no credit, but we credit the creator anyway.
=========================== */
const cloudinary = require("../config/cloudinary");

/** Best landscape photo for `query`, or null. */
async function findPhoto(query) {
  const key = process.env.PIXABAY_API_KEY;
  if (!key || !query) return null;
  const url = `https://pixabay.com/api/?${new URLSearchParams({
    key,
    q: String(query).slice(0, 100), // Pixabay's limit
    image_type: "photo",
    orientation: "horizontal",
    safesearch: "true",
    min_width: "1200",
    order: "popular",
    per_page: "20",
  })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(res.status === 429 ? "Pixabay rate limit reached" : `Pixabay search failed (${res.status})`);
  }
  const data = await res.json();
  const hits = Array.isArray(data.hits) ? data.hits.filter((h) => h.largeImageURL) : [];
  if (!hits.length) return null;
  // Some variety: one of the top 5, not always the first.
  const h = hits[Math.floor(Math.random() * Math.min(5, hits.length))];
  return {
    source_url: h.largeImageURL, // up to 1280px
    creator: h.user,
    page_url: h.pageURL,
    alt: String(h.tags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4).join(", "),
  };
}

/** Copies a photo into Cloudinary; returns its secure URL. */
async function copyToCloudinary(sourceUrl) {
  const result = await cloudinary.uploader.upload(sourceUrl, {
    folder: "fixer/articles",
    resource_type: "image",
    transformation: [{ width: 1600, crop: "limit", quality: "auto" }],
  });
  return result.secure_url;
}

/**
 * Cover photo for an article: { url, alt, credit } or null. Never throws:
 * an article without a photo is better than no article.
 */
async function coverPhoto(query) {
  try {
    const photo = await findPhoto(query);
    if (!photo?.source_url) return null;
    const url = await copyToCloudinary(photo.source_url);
    return { url, alt: photo.alt, credit: { name: photo.creator, url: photo.page_url } };
  } catch (err) {
    console.error("Cover photo failed:", err.message);
    return null;
  }
}

module.exports = { coverPhoto, findPhoto };
