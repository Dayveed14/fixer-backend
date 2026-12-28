const express = require("express");
const { verifyToken, authorize } = require("../middleware/auth");
const income = require("../controllers/Income.Controller");

const router = express.Router();
require("../utils/numericParams")(router, "id");

router.use(verifyToken, authorize("admin"));
router.get("/", income.getIncome);
router.post("/entries", income.addEntry);
router.delete("/entries/:id", income.removeEntry);

module.exports = router;
