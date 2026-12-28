/* ===========================
   CATALOGUE SERVICE — the price list of named services
   Reads the `services` table (admin Pricing page), falling back to
   config/services.js while it's empty. Prices charged to customers
   always come from here, never from the browser.
=========================== */
const Service = require("../models/Service.model");
const { SERVICES } = require("../config/services");
const { PricingValidationError } = require("./pricingService");
const memo = require("../utils/memo");

const LIMITS = { labour: [500, 1000000], name: 120, category: 40, note: 300, items: 100 };
const SERVICE_ID = /^[a-z0-9_]{2,40}$/;

async function loadServices() {
  const rows = await Service.findAll();
  if (!rows.length) return SERVICES.map((s, i) => ({ ...s, active: true, sort_order: i }));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    labour: r.labour === null ? null : Number(r.labour),
    remote: Boolean(r.remote),
    visit: Boolean(r.visit),
    pickup: Boolean(r.pickup),
    note: r.note || "",
    active: Boolean(r.active),
    sort_order: Number(r.sort_order) || 0,
  }));
}

const listServices = memo(loadServices);

const listActiveServices = async () => (await listServices()).filter((s) => s.active);

/** A service that can be booked and paid for this way ("remote" | "visit"), or null. */
async function getBookableService(id, mode) {
  if (typeof id !== "string" || !["remote", "visit"].includes(mode)) return null;
  const service = (await listActiveServices()).find((s) => s.id === id);
  return service && service[mode] && service.labour > 0 ? service : null;
}

function cleanText(value, max, label, required) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max) {
    throw new PricingValidationError(`${label} ${required ? "is required and " : ""}must be at most ${max} characters.`);
  }
  return text;
}

async function saveServices(items, adminId) {
  if (!Array.isArray(items) || !items.length || items.length > LIMITS.items) {
    throw new PricingValidationError(`Provide between 1 and ${LIMITS.items} services.`);
  }
  const seen = new Set();
  const clean = items.map((item, index) => {
    const id = typeof item?.id === "string" ? item.id.trim() : "";
    if (!SERVICE_ID.test(id)) throw new PricingValidationError(`Service id "${id}" must be 2–40 lowercase letters, numbers or underscores.`);
    if (seen.has(id)) throw new PricingValidationError(`Duplicate service: ${id}`);
    seen.add(id);

    const name = cleanText(item.name, LIMITS.name, "Service name", true);
    const category = cleanText(item.category, LIMITS.category, `${name}: category`, true);
    const note = cleanText(item.note, LIMITS.note, `${name}: note`, false);
    const [remote, visit, pickup] = [item.remote, item.visit, item.pickup].map(Boolean);
    if (!remote && !visit && !pickup) {
      throw new PricingValidationError(`${name}: choose at least one of remote, visit or pickup.`);
    }

    const labour = item.labour === null || item.labour === undefined || item.labour === "" ? null : Number(item.labour);
    if (labour === null && (remote || visit)) {
      throw new PricingValidationError(`${name}: remote and visit jobs are paid upfront, so they need a labour price.`);
    }
    if (labour !== null && (!Number.isInteger(labour) || labour < LIMITS.labour[0] || labour > LIMITS.labour[1])) {
      throw new PricingValidationError(`${name}: labour must be a whole number between ₦500 and ₦1,000,000.`);
    }
    return { id, name, category, labour, remote, visit, pickup, note, active: item.active !== false, sort_order: index };
  });

  await Service.saveAll(clean, adminId);
  listServices.clear();
  return listServices();
}

module.exports = { listServices, listActiveServices, getBookableService, saveServices };
