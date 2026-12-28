const express = require("express");
const services = require("../controllers/Service.Controller");
const { verifyToken, authorize } = require("../middleware/auth");

const router = express.Router();

router.get("/", services.getServices);
router.get("/all", verifyToken, authorize("admin"), services.getAllServices);
router.put("/", verifyToken, authorize("admin"), services.saveServices);

module.exports = router;
