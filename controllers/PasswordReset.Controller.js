/* ===========================
   FORGOT / RESET PASSWORD
   POST /api/users/forgot-password        { email }
   POST /api/users/reset-password/verify  { token }
   POST /api/users/reset-password         { token, password }
=========================== */
const passwordResetService = require("../services/passwordResetService");

const SENT_MESSAGE =
  "If that email has a Fixer account, we've sent a link to reset the password. It expires in a little while, so use it soon.";

exports.forgotPassword = async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email) return res.status(400).json({ message: "Enter the email you signed up with." });

  // Answer straight away, the same way every time, then do the work. The
  // reply never depends on whether the account exists (or how long the
  // email takes), so the form can't be used to look people up.
  res.json({ message: SENT_MESSAGE });

  try {
    const outcome = await passwordResetService.requestReset(email, { ip: req.ip });
    if (outcome === "throttled") console.warn(JSON.stringify({ event: "password_reset_throttled" }));
  } catch (err) {
    console.error("Password reset request failed:", err.message);
  }
};

exports.verifyResetToken = async (req, res) => {
  try {
    const result = await passwordResetService.checkToken(req.body?.token);
    if (!result) {
      return res.status(400).json({ valid: false, code: "INVALID_LINK", message: passwordResetService.INVALID_LINK });
    }
    return res.json({ valid: true, email: result.email });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body || {};
    await passwordResetService.resetPassword(token, password);
    return res.json({ message: "Your password has been reset. Sign in with your new password." });
  } catch (err) {
    if (err instanceof passwordResetService.PasswordResetError) {
      return res.status(err.status).json({ code: err.code, message: err.message });
    }
    console.error(err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};
