// The starter articles are well-formed and fit the admin's rules.
const STARTERS = require("../../db/seed/starterArticles");
const { CATEGORIES } = require("../../services/contentWriter");
const { articleHtml } = require("../../services/contentAutomation");
const { toSlug } = require("../../utils/validate");

it("there are ten, with unique titles and slugs", () => {
  expect(STARTERS).toHaveLength(10);
  expect(new Set(STARTERS.map((a) => toSlug(a.title))).size).toBe(10);
});

it.each(STARTERS.map((a) => [a.title, a]))("%s", (title, a) => {
  expect(title.length).toBeLessThanOrEqual(80);
  expect(CATEGORIES).toContain(a.category);
  expect(a.excerpt.length).toBeGreaterThan(40);
  expect(a.excerpt.length).toBeLessThanOrEqual(220);
  expect(a.tags.length).toBeGreaterThanOrEqual(3);
  expect(a.sections.length).toBeGreaterThanOrEqual(3);
  for (const s of a.sections) {
    expect(s.heading).toBeTruthy();
    expect(s.paragraphs.length + s.bullets.length).toBeGreaterThan(0);
  }
  expect(a.when_to_get_help).toMatch(/Fixer/);
  expect(a.image_query).toBeTruthy();
  const html = articleHtml(a);
  expect(html.match(/<h2>/g).length).toBe(a.sections.length + 1);
  expect(html).not.toMatch(/undefined|null/);
});
