/* ===========================
   VIDEO CALL CONTROLLER
   POST /api/bookings/:id/video-token — a LiveKit token to join the
   booking's call (customer, assigned technician or admin).
   POST /api/bookings/:id/meeting — kept for older app versions: returns
   the link to the call page instead of creating an external meeting.
=========================== */
const Booking = require("../models/Booking.model");
const videoService = require("../services/videoService");
const createNotification = require("../services/notificationService");
const { parseId } = require("../utils/validate");

function sendError(res, error) {
  if (error.name === "VideoCallError") {
    return res.status(error.status).json({ message: error.message, code: error.code });
  }
  console.error(error);
  return res.status(500).json({ message: "Internal Server Error" });
}

// Lets the customer know their technician is waiting in the call.
async function tellCustomerTechnicianJoined(booking) {
  try {
    if (await Booking.recentlyNotifiedCallStarted(booking.user_id, booking.id)) return;
    await createNotification({
      user_id: booking.user_id,
      role: "customer",
      type: "video_call",
      title: "Your technician is in the video call",
      message: `${booking.technician_first_name || "Your technician"} has joined the call for ${booking.booking_reference}. Join now.`,
      reference_id: booking.id,
      reference_type: "booking",
    });
  } catch (err) {
    console.error(`Video call notice for booking ${booking.id} failed:`, err.message);
  }
}

exports.getVideoToken = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid booking id." });

    const booking = await Booking.findForVideoCall(id);
    const call = await videoService.createJoinToken(booking, req.user);

    if (call.role === "technician") await tellCustomerTechnicianJoined(booking);

    return res.json({ ...call, booking_reference: booking.booking_reference });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.getCallLink = async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid booking id." });

    const booking = await Booking.findForVideoCall(id);
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    if (req.user.role === "technician" && Number(booking.technician_id) !== Number(req.user.id)) {
      return res.status(403).json({ message: "You are not assigned to this booking." });
    }
    if (booking.support_type !== "video") {
      return res.status(400).json({ message: "Only video calls have a meeting link." });
    }

    const url = videoService.callPageUrl(booking.id);
    await Booking.setVideoCallLink(booking.id, url);
    return res.json({ meeting_url: url, provider: "livekit" });
  } catch (error) {
    return sendError(res, error);
  }
};
