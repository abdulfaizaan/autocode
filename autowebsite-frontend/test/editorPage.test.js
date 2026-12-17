import { test } from "node:test";
import assert from "node:assert/strict";
import { editorStateFromPage, savedPageFromPage } from "../src/lib/editorPage.js";

const page = {
  id: "page_1",
  title: "Bakery site",
  sections: [
    { type: "hero", title: "Bakery site", body: "Fresh bread daily", cta: "Order" },
    { type: "about", title: "About", body: "Family bakery since 1990" },
  ],
  seo: { title: "Bakery site | Autosite", description: "Fresh bread daily", keywords: "bakery", altTextMissing: false },
  themeColor: "#7658ed",
};

test("save preserves generated section bodies and SEO values", () => {
  const state = editorStateFromPage(page);
  assert.equal(state.subtitle, "Fresh bread daily");
  assert.equal(state.buttonText, "Order");

  const saved = savedPageFromPage(page, {
    ...state,
    title: "New name",
    subtitle: "New hero copy",
    buttonText: "Buy",
    themeColor: "#ffffff",
  });

  assert.equal(saved.sections[0].body, "New hero copy");
  assert.equal(saved.sections[1].body, "Family bakery since 1990");
  assert.deepEqual(saved.seo, page.seo);
  assert.equal(saved.themeColor, "#ffffff");
});

test("restore state carries every editor field from the page", () => {
  const restored = {
    title: "Restored",
    themeColor: "#123456",
    sections: [{ type: "hero", title: "Restored", body: "Old copy", cta: "Old CTA" }],
    seo: {},
  };
  const state = editorStateFromPage(restored);
  assert.equal(state.title, "Restored");
  assert.equal(state.subtitle, "Old copy");
  assert.equal(state.buttonText, "Old CTA");
  assert.equal(state.themeColor, "#123456");
  assert.deepEqual(state.sections, restored.sections);
});
