// Cross-origin cookie rules, in one place so login/logout/the auth
// middleware can't drift out of sync with each other.
//
// The frontend (fixerng.app / Vercel) and backend (onrender.com) are on
// different domains, so this cookie is genuinely cross-site. Modern
// browsers require SameSite=None to be paired with Secure — and Secure
// cookies are refused entirely over plain http, so in local dev (usually
// http://localhost) we fall back to SameSite=Lax and no Secure flag.
// Set NODE_ENV=production (Render does this by default) to get the real
// cross-site settings.
const isProduction = process.env.NODE_ENV === "production";

const COOKIE_NAME = "fixer_token";

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  maxAge: 24 * 60 * 60 * 1000, // 1 day — matches the JWT's own expiresIn
  path: "/",
};

// The website and this API are on different domains, so browsers that block
// third-party cookies would drop the session. "Partitioned" lets the ones
// that support it (Chrome, Edge, recent Safari) keep it for fixerng.app only.
const sessionOptions = cookieOptions.secure ? { ...cookieOptions, partitioned: true } : cookieOptions;

function clearSession(res) {
  // Both kinds: people signed in before "Partitioned" have the plain one.
  const { maxAge, ...plain } = cookieOptions;
  res.clearCookie(COOKIE_NAME, plain);
  if (sessionOptions.partitioned) res.clearCookie(COOKIE_NAME, { ...plain, partitioned: true });
}

function setSession(res, token) {
  if (sessionOptions.partitioned) clearSession(res); // no leftover older session
  res.cookie(COOKIE_NAME, token, sessionOptions);
}

module.exports = { COOKIE_NAME, cookieOptions, setSession, clearSession };
