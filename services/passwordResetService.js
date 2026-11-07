/* ===========================
   PASSWORD RESET
   "Forgot password" → a one-time link by email → choose a new password.

   - The link carries 32 random bytes; only their SHA-256 is stored.
   - Links expire after PASSWORD_RESET_MINUTES (default 30) and work once.
   - Asking for a new link cancels the previous unused one.
   - The same answer is given whether or not the email has an account, so
     the form can't be used to find out who uses Fixer.
   - An account gets at most PASSWORD_RESET_MAX_PER_HOUR links an hour
     (default 3), so nobody can flood someone's inbox.
   - Resetting ends every session (all devices sign out) and emails the
     owner a notice.
=========================== */
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../config/db");
const User = require("../models/User.model");
const PasswordReset = require("../models/PasswordReset.model");
const { invalidateSession } = require("./sessionService");
const sendMail = require("./mailService");
const escapeHtml = require("../utils/escapeHtml");
const { isEmail, passwordProblem } = require("../utils/validate");

const envInt = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};
const linkMinutes = () => envInt("PASSWORD_RESET_MINUTES", 30);
const maxPerHour = () => envInt("PASSWORD_RESET_MAX_PER_HOUR", 3);
const appUrl = () => (process.env.APP_URL || "https://fixerng.app").replace(/\/+$/, "");

class PasswordResetError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

// base64url of 32 bytes = 43 characters. Anything else isn't one of ours.
const looksLikeToken = (token) => typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);

const resetLink = (token) => `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;

/**
 * Emails a reset link if the address has an account. Resolves to what
 * happened ("sent", "no_account", "throttled", "invalid"), for logs and
 * tests only — callers must never show it to the person asking.
 */
async function requestReset(email, { ip } = {}) {
  if (!isEmail(email)) return "invalid";
  const user = await User.findByEmail(email);
  if (!user) return "no_account";

  if ((await PasswordReset.countRecent(user.id, 60)) >= maxPerHour()) return "throttled";

  const token = crypto.randomBytes(32).toString("base64url");
  const minutes = linkMinutes();
  await PasswordReset.discardUnused(user.id);
  await PasswordReset.create({ userId: user.id, tokenHash: hashToken(token), minutes, ip });
  PasswordReset.purgeOld().catch(() => {});

  const link = resetLink(token);
  await sendMail(
    {
      to: user.email,
      subject: "Reset your Fixer password",
      html: `
        <p>Hi ${escapeHtml(user.first_name)},</p>
        <p>Someone (hopefully you) asked to reset the password for your Fixer account.</p>
        <p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#0b2545;color:#fff;border-radius:6px;text-decoration:none">Choose a new password</a></p>
        <p>Or paste this link into your browser:<br>${escapeHtml(link)}</p>
        <p>The link works once and expires in ${minutes} minutes.</p>
        <p>If you didn't ask for this, ignore this email — your password stays the same.</p>
        <p>Fixer Support</p>`,
      text: `Hi ${user.first_name},\n\nReset your Fixer password here (works once, expires in ${minutes} minutes):\n${link}\n\nIf you didn't ask for this, ignore this email.\n\nFixer Support`,
    },
    "support",
  );
  return "sent";
}

/** Is this link still usable? Returns the account's email, partly hidden. */
async function checkToken(token) {
  if (!looksLikeToken(token)) return null;
  const row = await PasswordReset.findUsable(hashToken(token));
  return row ? { email: maskEmail(row.email) } : null;
}

function maskEmail(email) {
  const [name, domain] = String(email).split("@");
  if (!domain) return "";
  const shown = name.length <= 2 ? name[0] : name.slice(0, 2);
  return `${shown}${"•".repeat(Math.max(1, Math.min(6, name.length - shown.length)))}@${domain}`;
}

const INVALID_LINK = "This reset link has expired or has already been used. Ask for a new one.";

/** Sets the new password. Throws PasswordResetError for anything the person should see. */
async function resetPassword(token, password) {
  const problem = passwordProblem(password);
  if (problem) throw new PasswordResetError(400, problem, "WEAK_PASSWORD");
  if (!looksLikeToken(token)) throw new PasswordResetError(400, INVALID_LINK, "INVALID_LINK");

  const tokenHash = hashToken(token);
  // Hash before taking the row lock: bcrypt is the slow part.
  const passwordHash = await bcrypt.hash(password, 10);

  const connection = await db.getConnection();
  let account;
  try {
    await connection.beginTransaction();
    account = await PasswordReset.findUsable(tokenHash, { lock: true }, connection);
    if (!account || !(await PasswordReset.markUsed(account.id, connection))) {
      await connection.rollback();
      throw new PasswordResetError(400, INVALID_LINK, "INVALID_LINK");
    }
    await User.setPasswordAndEndSessions(account.user_id, passwordHash, connection);
    await PasswordReset.discardUnused(account.user_id, connection);
    await connection.commit();
  } catch (err) {
    if (!(err instanceof PasswordResetError)) await connection.rollback().catch(() => {});
    throw err;
  } finally {
    connection.release();
  }

  invalidateSession(account.user_id);

  try {
    await sendMail(
      {
        to: account.email,
        subject: "Your Fixer password was reset",
        html: `
          <p>Hi ${escapeHtml(account.first_name)},</p>
          <p>The password for your Fixer account was just reset using a link sent to this email, and you've been signed out everywhere.</p>
          <p>If this wasn't you, reply to this email straight away so we can secure your account.</p>
          <p>Fixer Support</p>`,
      },
      "support",
    );
  } catch (err) {
    console.error("Password-reset notice failed:", err.message);
  }
  return { userId: account.user_id };
}

module.exports = {
  requestReset,
  checkToken,
  resetPassword,
  PasswordResetError,
  hashToken,
  maskEmail,
  INVALID_LINK,
};
