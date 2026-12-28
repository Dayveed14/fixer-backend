// Dates relative to "today" in Abuja, so route tests don't go stale.
const { nowInBusinessTz } = require("../../utils/schedule");

function addDays(dateString, days) {
  const [y, m, d] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

const today = () => nowInBusinessTz().date;
const tomorrow = () => addDays(today(), 1);
const yesterday = () => addDays(today(), -1);
const daysFromNow = (n) => addDays(today(), n);

/** The next day (from tomorrow) with full 9–5 hours, i.e. not a Sunday. */
function nextWorkday() {
  const date = addDays(today(), 1);
  const isSunday = new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
  return isSunday ? addDays(date, 1) : date;
}

module.exports = { nextWorkday, addDays, today, tomorrow, yesterday, daysFromNow };
