const catalogue = require("../services/catalogueService");

function handle(res, err, label) {
  if (err.name === "PricingValidationError") return res.status(400).json({ message: err.message });
  console.error(label, err);
  return res.status(500).json({ message: "Internal Server Error" });
}

/* GET /api/services (public) — the price list customers see. */
exports.getServices = async (req, res) => {
  try {
    const services = await catalogue.listActiveServices();
    return res.json(services.map(({ active, sort_order, ...service }) => service));
  } catch (err) {
    return handle(res, err, "Get services error:");
  }
};

/* GET /api/services/all (admin) — including switched-off services. */
exports.getAllServices = async (req, res) => {
  try {
    return res.json(await catalogue.listServices());
  } catch (err) {
    return handle(res, err, "Get all services error:");
  }
};

/* PUT /api/services (admin)  { services: [...] } — saves the whole list. */
exports.saveServices = async (req, res) => {
  try {
    const services = await catalogue.saveServices(req.body?.services, req.user.id);
    return res.json({ message: "Services updated", services });
  } catch (err) {
    return handle(res, err, "Save services error:");
  }
};
