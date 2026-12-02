import { test } from "node:test";
import assert from "node:assert/strict";
import { demoAnalysis, resultSchema } from "../src/lib/analysis";
test("demo never fabricates audio or visual inference", () => {
  const result = demoAnalysis("I love this excellent product");
  assert.equal(result.text?.label, "positive");
  assert.equal(result.audio, null);
  assert.equal(result.visual, null);
  assert.equal(result.source, "demo");
  assert.ok(resultSchema.safeParse(result).success);
});
test("neutral and empty inputs do not invent confidence", () => {
  assert.equal(demoAnalysis("a product on a desk").text?.score, 0);
  assert.equal(demoAnalysis("").text, null);
  assert.equal(demoAnalysis("bad awful").text?.label, "negative");
});
test("worker schema rejects invalid confidence", () => {
  const r = demoAnalysis("good");
  r.text!.score = 2;
  assert.equal(resultSchema.safeParse(r).success, false);
});
