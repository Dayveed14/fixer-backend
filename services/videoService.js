/* ===========================
   VIDEO CALLS (LiveKit)
   Video support calls happen inside Fixer itself: the customer and the
   technician join a private LiveKit room from the booking page.

   - One room per booking ("fixer-booking-<id>"). Rooms can only be
     joined with a token our server signs, and tokens are only given to
     the booking's customer, its assigned technician, or an admin.
   - The call opens VIDEO_JOIN_EARLY_MINUTES before the slot (default
     15) and closes VIDEO_JOIN_LATE_MINUTES after it starts (default
     120). Admins can join any time. Cancelled or completed bookings
     can't be joined.
   - Needs LIVEKIT_URL (wss://…), LIVEKIT_API_KEY and LIVEKIT_API_SECRET
     (LiveKit Cloud → Project → Settings → API keys, or a self-hosted
     LiveKit server).
=========================== */
const { AccessToken } = require("livekit-server-sdk");

const TZ = "Africa/Lagos";

const envMinutes = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

function config(env = process.env) {
  return {
    url: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
    earlyMinutes: envMinutes(env.VIDEO_JOIN_EARLY_MINUTES, 15),
    lateMinutes: envMinutes(env.VIDEO_JOIN_LATE_MINUTES, 120),
    appUrl: (env.APP_URL || "https://fixerng.app").replace(/\/+$/, ""),
  };
}

const isConfigured = (env = process.env) => {
  const c = config(env);
  return Boolean(c.url && c.apiKey && c.apiSecret);
};

const roomName = (bookingId) => `fixer-booking-${bookingId}`;

/** The page in the web app where the call happens. */
const callPageUrl = (bookingId, env = process.env) => `${config(env).appUrl}/call/${bookingId}`;

class VideoCallError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "VideoCallError";
    this.status = status;
    this.code = code;
  }
}

/** The booking's calendar day in Abuja, whatever timezone the DB driver used. */
function lagosDay(value) {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** When the booked slot starts (Abuja is UTC+1 all year). */
function bookingStart(booking) {
  const day = lagosDay(booking.booking_date);
  const time = String(booking.booking_time || "00:00").slice(0, 5).padStart(5, "0");
  return new Date(`${day}T${time}:00+01:00`);
}

function joinWindow(booking, env = process.env) {
  const { earlyMinutes, lateMinutes } = config(env);
  const start = bookingStart(booking);
  return {
    start,
    opensAt: new Date(start.getTime() - earlyMinutes * 60000),
    closesAt: new Date(start.getTime() + lateMinutes * 60000),
  };
}

const clock = (date) =>
  date.toLocaleTimeString("en-NG", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const day = (date) =>
  date.toLocaleDateString("en-NG", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });

/**
 * Who is this person in this call? Throws VideoCallError when they
 * can't join (yet). Returns their role in the call.
 */
function checkCanJoin(booking, user, { now = new Date(), env = process.env } = {}) {
  if (!booking) throw new VideoCallError(404, "Booking not found.", "NOT_FOUND");

  let callRole = null;
  if (user.role === "admin") callRole = "admin";
  else if (user.role === "technician" && Number(booking.technician_id) === Number(user.id)) callRole = "technician";
  else if (user.role === "user" && Number(booking.user_id) === Number(user.id)) callRole = "customer";
  if (!callRole) throw new VideoCallError(403, "You're not part of this call.", "FORBIDDEN");

  if (booking.support_type !== "video") {
    throw new VideoCallError(400, "This booking isn't a video call.", "NOT_VIDEO");
  }
  if (booking.payment_status && booking.payment_status !== "paid") {
    throw new VideoCallError(402, "This booking hasn't been paid for.", "NOT_PAID");
  }
  if (booking.status === "cancelled") {
    throw new VideoCallError(409, "This booking was cancelled.", "CANCELLED");
  }
  if (booking.status === "completed") {
    throw new VideoCallError(409, "This call has already been completed.", "ENDED");
  }

  const { start, opensAt, closesAt } = joinWindow(booking, env);
  if (callRole !== "admin") {
    if (now < opensAt) {
      throw new VideoCallError(
        409,
        `Your call is on ${day(start)} at ${clock(start)}. You can join from ${clock(opensAt)}.`,
        "TOO_EARLY",
      );
    }
    if (now > closesAt) {
      throw new VideoCallError(409, "This call's time has passed. Contact support to rebook.", "CALL_CLOSED");
    }
  }
  return { callRole, start, opensAt, closesAt };
}

/** Signs a LiveKit token for one person to join this booking's room. */
async function createJoinToken(booking, user, { now = new Date(), env = process.env } = {}) {
  if (!isConfigured(env)) {
    throw new VideoCallError(503, "Video calls aren't available right now. Please contact support.", "NOT_CONFIGURED");
  }
  const { callRole, start, closesAt } = checkCanJoin(booking, user, { now, env });
  const c = config(env);

  const displayName =
    callRole === "customer"
      ? `${booking.customer_first_name} ${booking.customer_last_name}`.trim()
      : callRole === "technician"
        ? `${booking.technician_first_name || "Technician"} (Fixer technician)`
        : "Fixer support";

  // Valid until the call window closes (at least 15 minutes, at most 4 hours).
  const ttlSeconds = Math.min(4 * 3600, Math.max(15 * 60, Math.round((closesAt - now) / 1000)));
  const room = roomName(booking.id);

  const token = new AccessToken(c.apiKey, c.apiSecret, {
    // One identity per person: joining again from another device replaces
    // the old connection instead of leaving a ghost in the call.
    identity: `${callRole}-${user.id}`,
    name: displayName,
    ttl: ttlSeconds,
    metadata: JSON.stringify({ role: callRole, booking_id: booking.id }),
  });
  token.addGrant({
    room,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true, // in-call chat
  });
  // No room settings in the token: LiveKit creates the room on first
  // join with its defaults, which works on every server version. Who can
  // join is already limited here (customer, assigned technician, admin).

  return {
    token: await token.toJwt(),
    url: c.url,
    room,
    role: callRole,
    name: displayName,
    starts_at: start.toISOString(),
    expires_at: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
  };
}

module.exports = {
  VideoCallError,
  isConfigured,
  roomName,
  callPageUrl,
  lagosDay,
  bookingStart,
  joinWindow,
  checkCanJoin,
  createJoinToken,
};
