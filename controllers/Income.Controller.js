/* ===========================
   INCOME (admin)
   GET    /api/income?month=2026-12   totals and every line behind them
   POST   /api/income/entries         { kind, amount, note, date?, job?: { type, id } }
   DELETE /api/income/entries/:id
=========================== */
const income = require("../services/incomeService");

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.expose) return res.status(err.status).json({ message: err.message });
    console.error("Income error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

exports.getIncome = handle(async (req, res) => {
  res.json(await income.report(req.query.month || undefined));
});

exports.addEntry = handle(async (req, res) => {
  res.status(201).json({ id: await income.addEntry(req.body, req.user.id) });
});

exports.removeEntry = handle(async (req, res) => {
  await income.removeEntry(req.params.id);
  res.json({ message: "Removed" });
});
