const db = require("../config/db");
const { parseId, parseLimit } = require("../utils/validate");
const { generateInviteLink } = require("../services/meshCentralService");
const createNotification = require("../services/notificationService");
const sendMail = require("../services/mailService");
const {
  confirmPayment,
  fulfillPayment,
  parseMetadata,
} = require("../services/paymentService");
const { sendPaymentError } = require("./Payment.Controller");
const pricing = require("../services/pricingService");
const { openSlots, findClash } = require("../services/slotService");
const {
  allSlots,
  normalizeTime,
  parseDate,
  DURATION_MINUTES,
  LEAD_MINUTES,
} = require("../utils/schedule");
const escapeHtml = require("../utils/escapeHtml");
const videoService = require("../services/videoService");
const Booking = require("../models/Booking.model");
const lifecycle = require("../services/shipmentLifecycle");
const { visitRefund } = require("../utils/refunds");

const TYPE_LABELS = {
  voice: "Voice call",
  video: "Video call",
  remote_desktop: "Remote support",
  visit: "Home or office visit",
};
const typeLabel = (booking) =>
  [booking.service_name, TYPE_LABELS[booking.support_type] || booking.support_type].filter(Boolean).join(" · ");

// The driver returns DATE columns as Date objects.
const dayText = (value) =>
  value instanceof Date
    ? value.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    : String(value ?? "");
const timeText = (value) => String(value ?? "").slice(0, 5);

const MAX_ISSUE_LENGTH = 2000;
const MAX_DEVICE_LENGTH = 60;

/* ===========================
   SUPPORT TYPES + SLOTS (public)
   GET /api/bookings/support-types
   GET /api/bookings/slots?date=YYYY-MM-DD&type=visit   (type optional)
=========================== */
exports.getSupportTypes = async (req, res) => {
  try {
    const types = await pricing.getSupportTypes();
    return res.json(types.map(({ id, title, amount }) => ({ id, title, amount })));
  } catch (err) {
    console.error("Support types error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

exports.getBookingSlots = async (req, res) => {
  const { date } = req.query;
  if (!parseDate(date)) {
    return res.status(400).json({ message: "date must be YYYY-MM-DD." });
  }
  const kind = req.query.type === "visit" ? "visit" : "booking";
  try {
    return res.json({
      date,
      lead_minutes: LEAD_MINUTES[kind],
      all: allSlots(kind, date),
      available: await openSlots(date, kind, req.user?.id),
    });
  } catch (err) {
    console.error("Booking slots error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

/* ===========================
   CREATE BOOKING
   Called when a customer completes the BookCall.jsx flow, after paying
   with a reference from POST /api/payments/initialize. The payment is
   re-verified with Paystack and checked against the server-side
   payment record (owner, amount, currency, support type and slot)
   before anything is written — see services/paymentService.js.
=========================== */

exports.createBooking = async (req, res) => {
  try {
    const {
      support_type, // "voice" | "video" | "remote" | "visit" (frontend ids)
      booking_date,
      booking_time,
      issue_summary,
      device,
      diagnosis_id,
      payment_reference,
    } = req.body || {};

    // Always the caller's own id from the verified token — a booking can
    // only ever be created for the account that's actually logged in.
    const user_id = req.user.id;

    if (
      !support_type ||
      !booking_date ||
      !booking_time ||
      !payment_reference
    ) {
      return res.status(400).json({
        message:
          "support_type, booking_date, booking_time and payment_reference are required.",
      });
    }

    // Visits are only sold as a named service, so they aren't in the call
    // price list. What was bought is read from the payment below.
    const typeInfo =
      support_type === "visit" ? { id: "visit", db: "visit" } : await pricing.getSupportType(support_type);

    if (!typeInfo) {
      return res.status(400).json({
        message: "Invalid support_type.",
      });
    }

    const bookingTime = normalizeTime(booking_time);
    if (!parseDate(booking_date) || !bookingTime) {
      return res.status(400).json({ message: "Invalid booking date or time." });
    }

    if (issue_summary && String(issue_summary).length > MAX_ISSUE_LENGTH) {
      return res.status(400).json({
        message: `issue_summary must be at most ${MAX_ISSUE_LENGTH} characters.`,
      });
    }

    if (device && String(device).length > MAX_DEVICE_LENGTH) {
      return res.status(400).json({
        message: `device must be at most ${MAX_DEVICE_LENGTH} characters.`,
      });
    }

    const [[customer]] = await db.query(
      "SELECT first_name, last_name, email FROM users WHERE id = ?",
      [user_id],
    );

    if (!customer) {
      return res.status(404).json({
        message: "Customer not found.",
      });
    }

    const payment = await confirmPayment({
      reference: payment_reference,
      userId: user_id,
      purpose: "booking",
      details: {
        support_type: typeInfo.id,
        booking_date,
        booking_time: bookingTime,
      },
    });

    const amountNaira = Number(payment.amount_kobo) / 100;

    // Service, price split and address come from the payment, never from
    // this request, so they are exactly what the customer paid for.
    const paid = parseMetadata(payment.metadata);
    const isVisit = typeInfo.db === "visit";

    const { entityId: bookingId, alreadyFulfilled } = await fulfillPayment({
      reference: payment.reference,
      entityType: "booking",
      actorUserId: user_id,
      create: async (connection) => {
        const [result] = await connection.query(
          `
          INSERT INTO bookings
          (
            booking_reference, user_id, support_type, booking_date,
            booking_time, duration, issue_summary, device, amount,
            payment_status, payment_reference, diagnosis_id, status,
            service_id, service_name, labour_amount, transport_fee,
            visit_zone, visit_area, visit_address, contact_phone
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)
          `,
          [
            "PENDING",
            user_id,
            typeInfo.db,
            booking_date,
            bookingTime,
            DURATION_MINUTES[isVisit ? "visit" : "booking"],
            issue_summary || null,
            device || null,
            amountNaira,
            payment.reference,
            diagnosis_id || null,
            paid.service_id || null,
            paid.service_name || null,
            paid.labour ?? null,
            paid.transport ?? null,
            paid.zone || null,
            paid.area || null,
            paid.address || null,
            paid.phone || null,
          ],
        );

        const id = result.insertId;
        await connection.query(
          "UPDATE bookings SET booking_reference = ? WHERE id = ?",
          [`#BK${1000 + id}`, id],
        );
        return id;
      },
    });

    const booking_reference = `#BK${1000 + Number(bookingId)}`;

    if (alreadyFulfilled) {
      return res.status(200).json({
        message: "Booking already confirmed for this payment",
        id: bookingId,
        booking_reference,
        amount: amountNaira,
      });
    }

    const customerName = `${customer.first_name} ${customer.last_name}`;
    const customerEmail = customer.email;

    // Video calls happen inside Fixer (LiveKit). The booking points at
    // its call page, so the link in emails and older app versions works.
    let meetingUrl = null;
    if (typeInfo.db === "video") {
      meetingUrl = videoService.callPageUrl(bookingId);
      try {
        await Booking.setVideoCallLink(bookingId, meetingUrl);
      } catch (linkError) {
        console.error("Call link not saved:", linkError.message);
      }
    }

    const label = typeLabel({ service_name: paid.service_name, support_type: typeInfo.db });
    const safeLabel = escapeHtml(label);
    const visitHtml = isVisit
      ? `<p><strong>Address:</strong> ${escapeHtml(`${paid.address}, ${paid.area}`)}</p>`
      : "";
    const paidHtml = paid.service_id
      ? `<p><strong>Paid:</strong> ₦${amountNaira.toLocaleString()}${
          isVisit
            ? ` (labour ₦${Number(paid.labour).toLocaleString()} + transport ₦${Number(paid.transport).toLocaleString()})`
            : ""
        }</p>`
      : "";
    const safeName = escapeHtml(customerName);
    const safeIssue = escapeHtml(issue_summary || "N/A");
    const timeLabel = bookingTime.slice(0, 5);

    // Notification/email failures shouldn't turn a successful booking into
    // a 500 for the customer — the row is already committed at this point.
    try {
      await createNotification({
        role: "admin",
        type: "booking",
        title: "New Booking",
        message: `${customerName} booked: ${label}, ${booking_date} at ${timeLabel}${isVisit ? `, ${paid.area}` : ""}.`.slice(0, 500),
        reference_id: bookingId,
        reference_type: "booking",
      });

      // Only possible if they paid after their 30-minute hold ran out.
      const clash = await findClash({
        type: "booking",
        id: bookingId,
        kind: isVisit ? "visit" : "booking",
        date: booking_date,
        time: bookingTime,
      });
      if (clash) {
        await createNotification({
          role: "admin",
          type: "booking",
          title: "Time clash: action needed",
          message: `${booking_reference} on ${booking_date} at ${bookingTime.slice(0, 5)} overlaps ${clash.reference}. Both have paid. Contact one customer to move them.`,
          reference_id: bookingId,
          reference_type: "booking",
        });
      }

      await createNotification({
        user_id,
        role: "customer",
        type: "booking",
        title: "Booking Confirmed",
        message: `Your booking ${booking_reference} has been received.`,
        reference_id: bookingId,
        reference_type: "booking",
      });

      if (process.env.ADMIN_EMAIL) {
        await sendMail({
          to: process.env.ADMIN_EMAIL,
          subject: "New Booking",
          html: `
                <h2>New Booking</h2>
                <p><strong>Customer:</strong> ${safeName}</p>
                <p><strong>Booked:</strong> ${safeLabel}</p>
                <p><strong>Date:</strong> ${booking_date}</p>
                <p><strong>Time:</strong> ${timeLabel}</p>
                ${visitHtml}
                ${paid.phone ? `<p><strong>Phone:</strong> ${escapeHtml(paid.phone)}</p>` : ""}
                ${paidHtml}
                <p><strong>Issue:</strong> ${safeIssue}</p>
                <p><strong>Booking Ref:</strong> ${booking_reference}</p>`,
        }, "admin");
      }

      if (customerEmail) {
        await sendMail({
          to: customerEmail,
          subject: "Booking Confirmation",
          html: `
                  <h2>Booking Confirmed</h2>
                  <p>Hi ${escapeHtml(customer.first_name)},</p>
                  <p>Your booking has been received successfully.</p>
                  <p><strong>Booking Ref:</strong> ${booking_reference}</p>
                  <p><strong>Booked:</strong> ${safeLabel}</p>
                  <p><strong>Date:</strong> ${booking_date}</p>
                  <p><strong>Time:</strong> ${timeLabel}</p>
                  ${visitHtml}
                  ${paidHtml}
                  <p>We'll assign a technician shortly.</p>
                  ${isVisit ? "<p>If your job needs a part, we'll confirm its price with you before we come. Cancel by the day before for a full refund. If you cancel on the day, we keep the transport fee and refund the labour.</p>" : ""}
                  ${meetingUrl ? `<p><strong>Your video call happens right inside Fixer.</strong> At your booked time, open <a href="${meetingUrl}">your call page</a> (it opens 15 minutes before) and allow your camera and microphone.</p>` : ""}
                  <p>Thank you,<br/>Fixer Support</p>
                  `,
        }, "support");
      }
    } catch (notifyError) {
      console.error(
        "Booking created but notification/email failed:",
        notifyError,
      );
    }

    return res.status(201).json({
      message: "Booking confirmed",
      id: bookingId,
      booking_reference,
      amount: amountNaira,
      meeting_url: meetingUrl,
    });
  } catch (error) {
    if (error.name === "PaymentError") {
      return sendPaymentError(res, error);
    }

    console.error(error);

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message: "This payment has already been used for a booking.",
      });
    }

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

/* ===========================
   GET BOOKINGS
   Filters: user_id, technician_id, status, today, upcoming, limit
=========================== */

exports.getBookings = async (req, res) => {
  try {
    // Everyone gets scoped to their own bookings except admins:
    // - a customer only ever sees their own (user_id forced to self)
    // - a technician only ever sees their own queue (technician_id forced to self)
    // - an admin can filter by whichever user_id/technician_id they pass
    const userId =
      req.user.role === "user"
        ? req.user.id
        : Number(req.query.user_id) || null;
    const technicianId =
      req.user.role === "technician"
        ? req.user.id
        : Number(req.query.technician_id) || null;
    const status = req.query.status || null;
    const today = req.query.today === "true";
    const upcoming = req.query.upcoming === "true";
    const limit = parseLimit(req.query.limit, 200);

    let sql = `
      SELECT
        bookings.id,
        bookings.booking_reference,
        bookings.user_id,
        CONCAT(customer.first_name, ' ', customer.last_name) AS customer_name,
        bookings.support_type,
        bookings.booking_date,
        bookings.booking_time,
        bookings.duration,
        bookings.issue_summary,
        bookings.device,
        bookings.amount,
        bookings.payment_status,
        bookings.meeting_url,
        bookings.service_id,
        bookings.service_name,
        bookings.labour_amount,
        bookings.transport_fee,
        bookings.visit_zone,
        bookings.visit_area,
        bookings.visit_address,
        COALESCE(bookings.contact_phone, customer.phone) AS customer_phone,
        bookings.technician_id,
        CONCAT(tech.first_name, ' ', tech.last_name) AS technician_name,
        bookings.ticket_id,
        bookings.status,
        bookings.created_at
      FROM bookings
      INNER JOIN users AS customer
        ON customer.id = bookings.user_id
      LEFT JOIN users AS tech
        ON tech.id = bookings.technician_id
    `;

    const params = [];
    const conditions = [];

    if (userId) {
      conditions.push("bookings.user_id = ?");
      params.push(userId);
    }

    if (technicianId) {
      conditions.push("bookings.technician_id = ?");
      params.push(technicianId);
    }

    if (status) {
      conditions.push("bookings.status = ?");
      params.push(status);
    }

    if (today) {
      conditions.push("bookings.booking_date = CURDATE()");
    }

    if (upcoming) {
      conditions.push("bookings.booking_date >= CURDATE()");
      conditions.push("bookings.status IN ('pending', 'confirmed')");
    }

    if (conditions.length) {
      sql += ` WHERE ${conditions.join(" AND ")}`;
    }

    sql += " ORDER BY bookings.booking_date ASC, bookings.booking_time ASC";

    if (limit) {
      sql += " LIMIT ?";
      params.push(limit);
    }

    const [bookings] = await db.query(sql, params);

    return res.json(bookings);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

/* ===========================
   GET SINGLE BOOKING (by id)
   Powers the customer-facing appointment detail page.
=========================== */

exports.getBookingById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await db.query(
      `
        SELECT
          bookings.id,
          bookings.booking_reference,
          bookings.user_id,
          CONCAT(customer.first_name, ' ', customer.last_name) AS customer_name,
          bookings.support_type,
          bookings.booking_date,
          bookings.booking_time,
          bookings.duration,
          bookings.issue_summary,
          bookings.device,
          bookings.amount,
          bookings.payment_status,
          bookings.meeting_url,
          bookings.service_id,
          bookings.service_name,
          bookings.labour_amount,
          bookings.transport_fee,
          bookings.visit_zone,
          bookings.visit_area,
          bookings.visit_address,
          COALESCE(bookings.contact_phone, customer.phone) AS customer_phone,
          bookings.technician_id,
          CONCAT(tech.first_name, ' ', tech.last_name) AS technician_name,
          tech.email AS technician_email,
          tech.phone AS technician_phone,
          bookings.ticket_id,
          bookings.status,
          bookings.created_at
        FROM bookings
        INNER JOIN users AS customer
          ON customer.id = bookings.user_id
        LEFT JOIN users AS tech
          ON tech.id = bookings.technician_id
        WHERE bookings.id = ?
      `,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Booking not found.",
      });
    }

    const booking = rows[0];

    // Ownership check: the customer who owns it, the technician assigned
    // to it, or an admin. Anyone else authenticated shouldn't be able to
    // pull up a stranger's booking just by guessing the id.
    const isOwner = req.user.role === "admin" ||
      booking.user_id === req.user.id ||
      booking.technician_id === req.user.id;

    if (!isOwner) {
      return res.status(403).json({
        message: "You do not have permission to view this booking.",
      });
    }

    return res.json(booking);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

/* ===========================
   ASSIGN TECHNICIAN (admin action)
   Moves status pending -> confirmed and auto-creates the
   linked repair ticket, per the agreed workflow.
=========================== */

exports.assignTechnician = async (req, res) => {
  const connection = await db.getConnection();

  try {
    const { id } = req.params;
    const technician_id = parseId(req.body?.technician_id);

    if (!technician_id) {
      connection.release();
      return res.status(400).json({
        message: "technician_id is required.",
      });
    }

    await connection.beginTransaction();

    const [[booking]] = await connection.query(
      `
        SELECT
          bookings.id,
          bookings.user_id,
          bookings.booking_reference,
          bookings.booking_date,
          bookings.booking_time,
          bookings.issue_summary,
          bookings.device,
          bookings.ticket_id,
          bookings.support_type,
          bookings.service_name,
          bookings.visit_address,
          bookings.visit_area,
          CONCAT(customer.first_name, ' ', customer.last_name) AS customer_name,
          customer.email AS customer_email
        FROM bookings
        INNER JOIN users AS customer
          ON customer.id = bookings.user_id
        WHERE bookings.id = ?
        FOR UPDATE
      `,
      [id],
    );

    if (!booking) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({
        message: "Booking not found.",
      });
    }

    // Needed for the technician notification/email below — also doubles
    // as a guard against assigning a nonexistent or non-technician id.
    const [[technician]] = await connection.query(
      "SELECT id, first_name, last_name, email, role FROM users WHERE id = ? AND role IN ('technician', 'admin')",
      [technician_id],
    );

    if (!technician) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({
        message: "Technician not found.",
      });
    }

    let ticketId = booking.ticket_id;

    // Only create a ticket the first time a technician is assigned —
    // reassigning later just updates technician_id on both rows.
    if (!ticketId) {
      const [ticketResult] = await connection.query(
        `
          INSERT INTO tickets
          (
            ticket_code,
            customer_id,
            customer_name,
            issue,
            device,
            priority,
            technician_id,
            status
          )
          VALUES (?, ?, ?, ?, ?, 'Medium', ?, 'Open')
        `,
        [
          "PENDING",
          booking.user_id,
          booking.customer_name,
          booking.issue_summary || booking.service_name || "Booked support call",
          booking.device,
          technician_id,
        ],
      );

      ticketId = ticketResult.insertId;

      const ticket_code = `#TK${1000 + ticketId}`;

      await connection.query(
        "UPDATE tickets SET ticket_code = ? WHERE id = ?",
        [ticket_code, ticketId],
      );
    } else {
      await connection.query(
        "UPDATE tickets SET technician_id = ? WHERE id = ?",
        [technician_id, ticketId],
      );
    }

    await connection.query(
      `
        UPDATE bookings
        SET technician_id = ?, ticket_id = ?, status = 'confirmed'
        WHERE id = ?
      `,
      [technician_id, ticketId, id],
    );

    await connection.commit();
    connection.release();

    // Notifications/emails run only after a successful commit, and are
    // isolated in their own try/catch — a failure here must not roll
    // back or fail a technician assignment that already succeeded.
    try {
      const technicianName = `${technician.first_name} ${technician.last_name}`;

      // An admin taking the job themselves doesn't need telling.
      const assignedToSelf = Number(technician_id) === Number(req.user.id);
      const where = booking.visit_address ? `${booking.visit_address}, ${booking.visit_area}` : null;

      if (!assignedToSelf) {
        await createNotification({
          user_id: technician_id,
          role: technician.role || "technician",
          type: "assignment",
          title: "New Job Assigned",
          message: `You've been assigned booking ${booking.booking_reference}.`,
          reference_id: ticketId,
          reference_type: "ticket",
        });
      }

      await createNotification({
        user_id: booking.user_id,
        role: "customer",
        type: "assignment",
        title: "Technician Assigned",
        message: `${technicianName} has been assigned to your booking ${booking.booking_reference}.`,
        reference_id: booking.id,
        reference_type: "booking",
      });

      if (technician.email && !assignedToSelf) {
        await sendMail({
          to: technician.email,
          subject: "New Job Assigned",
          html: `
                <h2>New job assigned</h2>

                <p>Hi ${escapeHtml(technician.first_name)},</p>

                <p>You've been assigned a new job.</p>

                <p><strong>Customer:</strong> ${escapeHtml(booking.customer_name)}</p>

                <p><strong>Job:</strong> ${escapeHtml(typeLabel(booking))}</p>

                <p><strong>Booking Ref:</strong> ${booking.booking_reference}</p>

                <p><strong>Date:</strong> ${dayText(booking.booking_date)}</p>

                <p><strong>Time:</strong> ${timeText(booking.booking_time)}</p>

                ${where ? `<p><strong>Address:</strong> ${escapeHtml(where)}</p>` : ""}

                <p><strong>Issue:</strong> ${escapeHtml(booking.issue_summary || "N/A")}</p>
                `,
        }, "notifications");
      }

      if (booking.customer_email) {
        await sendMail({
          to: booking.customer_email,
          subject: "A technician has been assigned to your booking",
          html: `
                <h2>Technician assigned</h2>

                <p>Hi,</p>

                <p>${escapeHtml(technicianName)} has been assigned to your booking ${booking.booking_reference}.</p>

                <p><strong>Date:</strong> ${dayText(booking.booking_date)}</p>

                <p><strong>Time:</strong> ${timeText(booking.booking_time)}</p>

                ${where ? `<p>We'll come to: ${escapeHtml(where)}</p>` : ""}

                <p>Thank you,<br/>Fixer Support</p>
                `,
        }, "support");
      }
    } catch (notifyError) {
      console.error(
        "Technician assigned but notification/email failed:",
        notifyError,
      );
    }

    return res.json({
      message: "Technician assigned and ticket linked",
      ticket_id: ticketId,
    });
  } catch (error) {
    await connection.rollback();
    connection.release();

    console.error(error);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

/* ===========================
   UPDATE BOOKING STATUS
   For completed / cancelled / missed transitions.
=========================== */

exports.updateBookingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    let cancelledByCustomer = null;

    const allowedStatuses = [
      "pending",
      "confirmed",
      "completed",
      "cancelled",
      "missed",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: "Invalid status.",
      });
    }

    // Customers may only cancel their own booking — nothing else.
    // Technicians may only move bookings that are actually assigned to
    // them. Admins can set any status on any booking.
    if (req.user.role === "user") {
      if (status !== "cancelled") {
        return res.status(403).json({
          message: "You can only cancel your own booking.",
        });
      }

      const [[booking]] = await db.query(
        `SELECT user_id, booking_reference, status, support_type, service_name,
                booking_date, booking_time, amount, labour_amount, payment_reference
           FROM bookings WHERE id = ?`,
        [id],
      );

      if (!booking) {
        return res.status(404).json({ message: "Booking not found." });
      }

      if (booking.user_id !== req.user.id) {
        return res.status(403).json({
          message: "You do not have permission to cancel this booking.",
        });
      }

      if (["completed", "missed", "cancelled"].includes(booking.status)) {
        return res.status(409).json({ message: `This booking is already ${booking.status}.` });
      }
      cancelledByCustomer = booking;
    } else if (req.user.role === "technician") {
      const [[booking]] = await db.query(
        "SELECT technician_id FROM bookings WHERE id = ?",
        [id],
      );

      if (!booking) {
        return res.status(404).json({ message: "Booking not found." });
      }

      if (booking.technician_id !== req.user.id) {
        return res.status(403).json({
          message: "You are not assigned to this booking.",
        });
      }
    }

    await db.query("UPDATE bookings SET status = ? WHERE id = ?", [status, id]);

    // Keep the linked ticket in step, so finishing the call finishes the
    // job everywhere. No amount is needed — the customer already paid.
    const ticketStatus = { completed: "Completed", cancelled: "Cancelled", missed: "Cancelled" }[status];
    if (ticketStatus === "Completed") {
      await db.query(
        "UPDATE tickets SET status = 'Completed' WHERE id = (SELECT ticket_id FROM bookings WHERE id = ?)",
        [id],
      );
    }

    // Nobody should set off for a visit the customer has called off.
    if (cancelledByCustomer) {
      const b = cancelledByCustomer;
      const refund = b.support_type === "visit" ? visitRefund(b) : null;
      const refundText =
        refund === null
          ? "Refund it in Paystack if due."
          : `Refund ₦${refund.toLocaleString()} in Paystack${refund < Number(b.amount) ? " (cancelled on the day, so transport is kept)" : ""}.`;
      const text = `${b.booking_reference} (${typeLabel(b)}) on ${dayText(b.booking_date)} at ${timeText(b.booking_time)} was cancelled by the customer. They paid ₦${Number(b.amount || 0).toLocaleString()} (payment ${b.payment_reference}). ${refundText}`;
      try {
        await createNotification({
          role: "admin",
          type: "booking",
          title: "Booking cancelled by customer",
          message: text.slice(0, 500),
          reference_id: Number(id),
          reference_type: "booking",
        });
        if (process.env.ADMIN_EMAIL) {
          await sendMail({ to: process.env.ADMIN_EMAIL, subject: `Cancelled: ${b.booking_reference}`, html: `<p>${escapeHtml(text)}</p>` }, "admin");
        }
      } catch (notifyError) {
        console.error("Cancellation notice failed:", notifyError.message);
      }
    }

    return res.json({
      message: "Booking status updated",
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Internal Server Error",
    });
  }
};

/* ===========================
   START REMOTE SESSION
   Generates a time-limited MeshCentral invite link for a confirmed
   booking. The technician sends this link to the customer; once they
   open it and install the temporary agent, the device shows up in the
   MeshCentral dashboard for the technician to take control from.
=========================== */

exports.startRemoteSession = async (req, res) => {
  try {
    const { id } = req.params;

    const [[booking]] = await db.query(
      `
        SELECT
          bookings.id,
          bookings.status,
          bookings.booking_reference,
          bookings.support_type,
          bookings.technician_id,
          CONCAT(customer.first_name, ' ', customer.last_name) AS customer_name,
          customer.email AS customer_email,
          CONCAT(tech.first_name, ' ', tech.last_name) AS technician_name
        FROM bookings
        INNER JOIN users AS customer
          ON customer.id = bookings.user_id
        LEFT JOIN users AS tech
          ON tech.id = bookings.technician_id
        WHERE bookings.id = ?
      `,
      [id],
    );

    if (!booking) {
      return res.status(404).json({
        message: "Booking not found.",
      });
    }

    if (req.user.role === "technician" && booking.technician_id !== req.user.id) {
      return res.status(403).json({
        message: "You are not assigned to this booking.",
      });
    }

    // MeshCentral is only for remote-support bookings. Voice calls are
    // made by the technician; video calls happen in the app's call page.
    if (booking.support_type && booking.support_type !== "remote_desktop") {
      return res.status(400).json({
        message:
          booking.support_type === "video"
            ? "This is a video call — join it from the booking instead."
            : "This is a voice call — call the customer instead.",
      });
    }

    if (booking.status !== "confirmed") {
      return res.status(400).json({
        message: "Only confirmed bookings can start a remote session.",
      });
    }

    const inviteLink = await generateInviteLink({ hours: 2 });

    // Isolated in its own try/catch — a mail failure shouldn't turn an
    // already-generated session into a 500 for the technician. They
    // still get inviteLink back in the response either way.
    if (booking.customer_email) {
      try {
        await sendMail({
          to: booking.customer_email,
          subject: "Your remote support session is ready",
          html: `
                <h2>Remote support session ready</h2>

                <p>Hi ${booking.customer_name},</p>

                <p>${booking.technician_name || "Your technician"} is ready to start your remote support session for booking ${booking.booking_reference}.</p>

                <p>Click the link below to install a temporary connection tool and begin:</p>

                <p><a href="${inviteLink}">${inviteLink}</a></p>

                <p>This link expires in 2 hours and only needs to be used once.</p>

                <p>Thank you,<br/>Fixer Support</p>
                `,
        }, "support");
      } catch (mailError) {
        console.error("Remote session started but email failed:", mailError);
      }
    }

    return res.json({ inviteLink });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: error.message || "Internal Server Error",
    });
  }
};



/* ===========================
   TAKE A DEVICE AWAY FROM A VISIT
   POST /api/bookings/:id/take-in  { device, brand, fault }
   For when a visit shows the device needs a specialist or more time.
   Creates the shipment (already collected, no pickup fee) so it goes
   through the usual diagnosis → quote → repair → return steps, and
   completes the visit.
=========================== */
exports.takeDeviceIn = async (req, res) => {
  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const device = text(req.body?.device);
  const brand = text(req.body?.brand);
  const fault = text(req.body?.fault);
  if (!device || device.length > 60 || !brand || brand.length > 120 || !fault || fault.length > 500) {
    return res.status(400).json({ message: "Enter the device type, brand/model and what's wrong with it." });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT bookings.*, CONCAT(customer.first_name, ' ', customer.last_name) AS customer_name,
              customer.email AS customer_email, customer.phone AS account_phone
         FROM bookings INNER JOIN users AS customer ON customer.id = bookings.user_id
        WHERE bookings.id = ? FOR UPDATE`,
      [req.params.id],
    );
    const booking = rows[0];

    let refusal = null;
    if (!booking) refusal = [404, "Booking not found."];
    else if (req.user.role === "technician" && Number(booking.technician_id) !== Number(req.user.id)) {
      refusal = [403, "You are not assigned to this booking."];
    } else if (booking.support_type !== "visit") refusal = [400, "Only a visit can be turned into a repair."];
    else if (booking.status !== "confirmed") refusal = [409, "Only a confirmed visit can be turned into a repair."];
    if (refusal) {
      await connection.rollback();
      return res.status(refusal[0]).json({ message: refusal[1] });
    }

    const [result] = await connection.query(
      `INSERT INTO shipments
         (reference, user_id, name, email, phone, device, brand, fault, address, city, pickup_zone,
          notes, pickup_date, pickup_time, fee_amount, payment_status, payment_reference, status)
       VALUES ('PENDING', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'paid', ?, 'device_collected')`,
      [
        booking.user_id,
        booking.customer_name,
        booking.customer_email,
        booking.contact_phone || booking.account_phone || "",
        device,
        brand,
        fault,
        booking.visit_address,
        `${booking.visit_area}, Abuja`,
        booking.visit_zone,
        `Collected during visit ${booking.booking_reference}. Already paid ₦${Number(booking.amount).toLocaleString()} for the visit.`,
        booking.booking_date,
        booking.booking_time,
        `VISIT_${booking.id}`,
      ],
    );
    const id = result.insertId;
    const reference = `FXR-${1000 + id}`;
    await connection.query("UPDATE shipments SET reference = ? WHERE id = ?", [reference, id]);
    await lifecycle.recordEvent(connection, {
      shipmentId: id,
      status: "device_collected",
      note: `Collected during your visit ${booking.booking_reference}. No pickup fee.`,
      actorRole: req.user.role,
      actorUserId: req.user.id,
    });
    await connection.query("UPDATE bookings SET status = 'completed' WHERE id = ?", [booking.id]);
    if (booking.ticket_id) {
      await connection.query("UPDATE tickets SET status = 'Completed' WHERE id = ?", [booking.ticket_id]);
    }
    await connection.commit();

    await lifecycle.notify(
      { id, reference, user_id: booking.user_id, name: booking.customer_name, email: booking.customer_email, device, brand },
      "device_collected",
    );
    return res.status(201).json({ message: "Device added to repairs", id, reference });
  } catch (err) {
    await connection.rollback();
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "The device from this visit has already been added." });
    }
    console.error("Take device in error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  } finally {
    connection.release();
  }
};
