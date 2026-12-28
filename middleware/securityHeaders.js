/* ===========================
   SECURITY HEADERS
   This is a JSON API: nothing here should be shown in a frame, guessed to
   be another file type, or (when signed in) kept by a shared cache.
=========================== */
module.exports = function securityHeaders(req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  if (process.env.NODE_ENV === "production") {
    res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  if (req.headers.authorization || req.headers.cookie) res.set("Cache-Control", "no-store");
  next();
};
