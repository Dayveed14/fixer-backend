const express = require("express");
const router = express.Router();
require("../utils/numericParams")(router, "id");

const {
  getNotifications,
  markAsRead,
  markAllAsRead,
} = require("../controllers/Notification.Controller");
const { verifyToken } = require("../middleware/auth");

router.get("/", verifyToken, getNotifications);
router.patch("/:id/read", verifyToken, markAsRead);
router.patch("/read-all", verifyToken, markAllAsRead);

module.exports = router;
