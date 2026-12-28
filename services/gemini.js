const { GoogleGenAI } = require("@google/genai");

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

// --------------------------------------------------
// Models: the main one, then a lighter one if it's busy or slow.
// They must be different models. (gemini-3.7-flash isn't: Google now
// sends it to 3.8, so it's busy whenever 3.8 is.)
//
// FixBot gives up after AI_TIMEOUT_MS (20s) in total, so the main model
// gets one short try and the fallback gets the time that's left.
// --------------------------------------------------

const PRIMARY_TIMEOUT_MS = 9000;
const FALLBACK_TIMEOUT_MS = 10000;

const isBusy = (err) =>
  [429, 500, 503].includes(err.status || err.code) ||
  /unavailable|high demand|overloaded/i.test(err.message || "");

async function askModel(model, contents, timeoutMs, thinkingConfig) {
  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      responseMimeType: "application/json",
      abortSignal: AbortSignal.timeout(timeoutMs),
      ...(thinkingConfig && { thinkingConfig }),
    },
  });
  return JSON.parse(String(response.text || "").trim());
}

async function generateDiagnosis(prompt) {
  const primary = process.env.FIXBOT_AI_MODEL || "gemini-3.8-flash";
  const fallback = process.env.FIXBOT_AI_FALLBACK_MODEL || "gemini-3.5-flash-lite";

  try {
    // Less "thinking" than the default: quicker, and plenty for a first diagnosis.
    return await askModel(primary, prompt, PRIMARY_TIMEOUT_MS, { thinkingLevel: "LOW" });
  } catch (err) {
    console.warn(`FixBot: ${primary} failed (${err.message}). Trying ${fallback}...`);
  }

  const deadline = Date.now() + FALLBACK_TIMEOUT_MS;
  try {
    return await askModel(fallback, prompt, FALLBACK_TIMEOUT_MS);
  } catch (err) {
    const left = deadline - Date.now() - 1000;
    if (!isBusy(err) || left < 3000) throw err;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return askModel(fallback, prompt, left);
  }
}

// --------------------------------------------------
// AI Diagnosis
// --------------------------------------------------

async function analyzeIssue(data) {
  const {
    deviceType,
    brand,
    primaryFault,
    selectedSymptoms = [],
    description = "",
  } = data;

  const prompt = `
You are Fixer's AI technical diagnosis assistant.

You are an experienced computer hardware and software technician.

Analyze the customer's device problem using the information provided below.

DEVICE TYPE:
${deviceType}

BRAND / MODEL:
${brand || "Not provided"}

PRIMARY FAULT:
${primaryFault}

SELECTED SYMPTOMS:
${selectedSymptoms.join(", ") || "None provided"}

CUSTOMER DESCRIPTION:
${description || "No additional description provided"}

Your task is to:

1. Identify the most likely problem.
2. Estimate your confidence from 0 to 100.
3. Determine the severity.
4. List the most likely causes.
5. Provide safe troubleshooting steps the customer can try.
6. Determine whether the customer should book a technician.
7. Determine whether mail-in repair may be appropriate.

Important:

- Do not claim certainty when the symptoms are ambiguous.
- Do not recommend dangerous electrical or hardware procedures to an ordinary customer.
- If the problem could involve electrical damage, liquid damage, burning smell, smoke, swollen battery, or other safety risks, recommend professional service.
- Keep troubleshooting steps practical and easy to understand.
- Do not invent information that was not provided.

Return ONLY valid JSON using this exact structure:

{
  "likelyProblem": "",
  "confidence": 0,
  "severity": "",
  "causes": [],
  "steps": [],
  "estimatedRepair": "",
  "bookTechnician": false,
  "mailInRepair": false
}
`;

  return generateDiagnosis(prompt);
}

module.exports = analyzeIssue;
