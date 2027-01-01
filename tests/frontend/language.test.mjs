import { test } from "node:test";
import assert from "node:assert/strict";
import {
  translations,
  translate,
  messages,
} from "../../application/frontend/messages.ts";
test("bilingual UI labels have a non-empty translation and English fallback", () => {
  for (const [english, chinese] of Object.entries(translations)) {
    assert.ok(english.trim() && chinese.trim());
    assert.equal(translate(false, english), english);
    assert.equal(translate(true, english), chinese);
  }
  for (const label of Object.values(messages)) assert.ok(label.trim());
});
