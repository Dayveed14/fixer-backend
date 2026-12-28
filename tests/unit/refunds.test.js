const { visitRefund } = require("../../utils/refunds");

const visit = { booking_date: "2026-11-05", booking_time: "11:00:00", amount: "11000.00", labour_amount: "7000.00" };

it.each([
  ["days before", "2026-11-03T09:00:00Z", 11000],
  ["11:59 PM the day before, Abuja time", "2026-11-04T22:59:00Z", 11000],
  ["just after midnight on the day", "2026-11-04T23:01:00Z", 7000],
  ["a minute before the visit", "2026-11-05T09:59:00Z", 7000],
  ["once the visit time has come", "2026-11-05T10:00:00Z", null],
  ["the day after", "2026-11-06T10:00:00Z", null],
])("%s", (_label, now, refund) => {
  expect(visitRefund(visit, new Date(now))).toBe(refund);
});

it("reads the Date objects the database driver returns", () => {
  expect(visitRefund({ ...visit, booking_date: new Date(2026, 10, 5) }, new Date("2026-11-04T10:00:00Z"))).toBe(11000);
});
