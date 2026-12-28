// FixBot's AI call: a busy or slow main model must hand over to a different one.
const mockGenerate = jest.fn();
jest.mock("@google/genai", () => ({ GoogleGenAI: jest.fn(() => ({ models: { generateContent: mockGenerate } })) }));
const analyzeIssue = jest.requireActual("../../services/gemini");

const ISSUE = { deviceType: "Laptop", primaryFault: "Won't boot" };
const answer = { text: '{"likelyProblem":"Bad RAM"}' };
const busy = () => Object.assign(new Error("The model is overloaded."), { status: 503 });
const modelsAsked = () => mockGenerate.mock.calls.map(([p]) => p.model);

beforeEach(() => {
  mockGenerate.mockReset();
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.FIXBOT_AI_MODEL;
});

it("uses the main model when it answers", async () => {
  mockGenerate.mockResolvedValueOnce(answer);
  await expect(analyzeIssue(ISSUE)).resolves.toEqual({ likelyProblem: "Bad RAM" });
  expect(modelsAsked()).toEqual(["gemini-3.8-flash"]);
});

it("goes straight to a different model when the main one is busy", async () => {
  mockGenerate.mockRejectedValueOnce(busy()).mockResolvedValueOnce(answer);
  await expect(analyzeIssue(ISSUE)).resolves.toEqual({ likelyProblem: "Bad RAM" });
  expect(modelsAsked()).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite"]);
});

it("gives up on a main model that hangs, leaving time for the fallback", async () => {
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const limits = [];
  jest.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return realTimeout(20);
  });
  mockGenerate
    .mockImplementationOnce(({ config }) => new Promise((_, reject) => {
      config.abortSignal.addEventListener("abort", () => reject(config.abortSignal.reason));
    }))
    .mockResolvedValueOnce(answer);
  await expect(analyzeIssue(ISSUE)).resolves.toEqual({ likelyProblem: "Bad RAM" });
  expect(limits[0] + limits[1]).toBeLessThan(20000); // inside AI_TIMEOUT_MS
});

it("tries the fallback once more if that's busy too, then fails", async () => {
  mockGenerate.mockRejectedValue(busy());
  await expect(analyzeIssue(ISSUE)).rejects.toThrow(/overloaded/);
  expect(modelsAsked()).toEqual(["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash-lite"]);
});

it("the model can be changed from the environment", async () => {
  process.env.FIXBOT_AI_MODEL = "gemini-3.6-flash";
  mockGenerate.mockResolvedValueOnce(answer);
  await analyzeIssue(ISSUE);
  expect(modelsAsked()).toEqual(["gemini-3.6-flash"]);
});
