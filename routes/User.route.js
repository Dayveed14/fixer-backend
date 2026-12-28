const express = require("express");

const router = express.Router();
require("../utils/numericParams")(router, "id");

const {
  registerUser,
  loginUser,
  logoutUser,
  getMe,
  createUser,
  getTechnicians,
  getUsers,
  changePassword,
  setAvatar,
  removeAvatar,
  getUserById,
  updateUser,
  deleteUser,
} = require("../controllers/User.Controller");
const { avatarUpload } = require("../middleware/upload");
const { verifyToken, authorize } = require("../middleware/auth");
const { forgotPassword, verifyResetToken, resetPassword } = require("../controllers/PasswordReset.Controller");
const {
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  passwordLimiter,
  avatarLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
} = require("../middleware/rateLimit");

router.post("/register", registerLimiter, registerUser);

router.post("/login", loginIpLimiter, loginLimiter, loginUser);

router.post("/logout", logoutUser);

// Forgot password (signed out): email a one-time link, check it, use it.
router.post("/forgot-password", forgotPasswordLimiter, forgotPassword);
router.post("/reset-password/verify", resetPasswordLimiter, verifyResetToken);
router.post("/reset-password", resetPasswordLimiter, resetPassword);

router.get("/me", verifyToken, getMe);

// Any logged-in role changes their own password.
router.patch("/me/password", verifyToken, passwordLimiter, changePassword);

// Any logged-in role adds, changes or removes their own photo.
router.put("/me/avatar", verifyToken, avatarLimiter, avatarUpload.single("avatar"), setAvatar);
router.delete("/me/avatar", verifyToken, avatarLimiter, removeAvatar);

// Admin-only: provisions technician/staff accounts
router.post("/create", verifyToken, authorize("admin"), createUser);

// Any authenticated user (customers need this to pick a technician when booking)
router.get("/technicians", verifyToken, getTechnicians);

// Full user list with contact info — admin only
router.get("/", verifyToken, authorize("admin"), getUsers);

// Admin: view, edit and delete customer/technician accounts.
router.get("/:id", verifyToken, authorize("admin"), getUserById);
router.patch("/:id", verifyToken, authorize("admin"), updateUser);
router.delete("/:id", verifyToken, authorize("admin"), deleteUser);

module.exports = router;
