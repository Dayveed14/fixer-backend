const express = require("express");

const router = express.Router();
require("../utils/numericParams")(router, "id");

const {
  createBooking,
  getBookings,
  getBookingById,
  assignTechnician,
  updateBookingStatus,
  startRemoteSession,
  getSupportTypes,
  getBookingSlots,
  takeDeviceIn,
} = require("../controllers/Booking.Controller");
const { getVideoToken, getCallLink } = require("../controllers/Video.Controller");
const { paymentFlowLimiter } = require("../middleware/rateLimit");
const { verifyToken, authorize, optionalAuth } = require("../middleware/auth");

// Public: prices and time slots for the BookCall picker.
router.get("/support-types", getSupportTypes);
// (A logged-in customer isn't blocked by their own unfinished checkout.)
router.get("/slots", optionalAuth, getBookingSlots);

router.post("/", verifyToken, paymentFlowLimiter, createBooking);

// Open to any authenticated role — a customer uses this for their own
// dashboard (?user_id=me), a technician for their own queue, and an
// admin for everything. The role-based scoping/ownership enforcement
// happens inside the controller, not here.
router.get("/", verifyToken, getBookings);

router.get("/:id", verifyToken, getBookingById);

router.patch("/:id/assign", verifyToken, authorize("admin"), assignTechnician);

// Open to any authenticated role — customers cancel their own booking
// through this same endpoint. Fine-grained rules (who can set what,
// on which booking) are enforced inside the controller.
router.patch("/:id/status", verifyToken, updateBookingStatus);

router.post(
  "/:id/remote-session",
  verifyToken,
  authorize("admin", "technician"),
  startRemoteSession,
);

// The device needs to leave a visit for repair.
router.post("/:id/take-in", verifyToken, authorize("admin", "technician"), takeDeviceIn);

// In-app video calls (LiveKit): a token to join this booking's call.
router.post("/:id/video-token", verifyToken, authorize("admin", "technician", "user"), getVideoToken);

// Older app versions ask for a "meeting link": they get the call page.
router.post("/:id/meeting", verifyToken, authorize("admin", "technician"), getCallLink);

module.exports = router;
