/* ===========================
   SERVICE CATALOGUE — launch defaults
   What customers can book by name. Admins edit these on the Pricing page
   (table `services`); this list is used until that table has rows.

   labour  — what the customer pays for the work (null = quoted after diagnosis)
   remote / visit / pickup — how the job can be done
   note    — shown under the service (parts, licences, exceptions)
=========================== */
const PARTS = "The part is extra. We'll confirm its price with you before we come.";

const SERVICES = [
  { id: "windows_install", name: "Windows installation or upgrade", category: "Software", labour: 10000, remote: false, visit: true, pickup: true, note: "Windows licence not included. Back up your files first." },
  { id: "office_install", name: "Microsoft Office installation", category: "Software", labour: 10000, remote: true, visit: true, pickup: false, note: "Office licence not included." },
  { id: "windows_office_bundle", name: "Windows + Office + drivers", category: "Software", labour: 17000, remote: false, visit: true, pickup: true, note: "Licences not included. Back up your files first." },
  { id: "software_drivers", name: "Drivers or other software", category: "Software", labour: 5000, remote: true, visit: true, pickup: false, note: "Paid software licences not included." },
  { id: "cleanup_virus", name: "Virus removal or slow laptop clean-up", category: "Software", labour: 8000, remote: true, visit: true, pickup: false, note: "" },
  { id: "ram", name: "RAM replacement or upgrade", category: "Hardware", labour: 7000, remote: false, visit: true, pickup: true, note: PARTS },
  { id: "ssd", name: "SSD upgrade", category: "Hardware", labour: 7000, remote: false, visit: true, pickup: true, note: PARTS },
  { id: "ssd_windows", name: "SSD upgrade + Windows installation", category: "Hardware", labour: 15000, remote: false, visit: true, pickup: true, note: "The SSD and Windows licence are extra. Back up your files first." },
  { id: "battery", name: "Laptop battery replacement", category: "Hardware", labour: 7000, remote: false, visit: true, pickup: true, note: PARTS },
  { id: "fan_cleaning", name: "Fan cleaning + new thermal paste", category: "Hardware", labour: 8000, remote: false, visit: true, pickup: true, note: "" },
  { id: "keyboard", name: "Laptop keyboard replacement", category: "Hardware", labour: 10000, remote: false, visit: true, pickup: true, note: "The keyboard is extra. Some laptops must be fully stripped, which costs ₦15,000. We'll tell you before we come." },
  { id: "diagnosis_visit", name: "Diagnosis at your home or office", category: "Not sure what's wrong", labour: 5000, remote: false, visit: true, pickup: false, note: "Taken off the labour price if you go ahead with the repair." },
  { id: "screen", name: "Screen replacement", category: "Specialist repairs", labour: null, remote: false, visit: false, pickup: true, note: "We collect it, check it and send you a quote to approve." },
  { id: "motherboard", name: "Motherboard faults (no power, charging, IC)", category: "Specialist repairs", labour: null, remote: false, visit: false, pickup: true, note: "We collect it, check it and send you a quote to approve." },
];

module.exports = { SERVICES };
