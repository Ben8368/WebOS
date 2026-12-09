import test from "node:test";
import assert from "node:assert/strict";
import { parseReply, makePrompt } from "../src/algorithm.js";

const token = "LC12345678901234567890";
const images = Array.from({ length: 5 }, (_, i) => ({
  index: i + 1,
  result: "无法确定",
  confidence: "低",
  reason: "视觉证据不足 {测试}",
}));
const json = JSON.stringify({ task: token, images });

test("strict five-image reply and terminal token", () => {
  assert.deepEqual(parseReply(`\`\`\`json\n${json}\n\`\`\`\nEND_${token}`, token), images);
  assert.equal(parseReply(json, token), null);
  assert.equal(parseReply(makePrompt("东京塔", token), token), null);
  assert.equal(parseReply(JSON.stringify({ task: token, images: [...images.slice(0, 4), images[0]] }) + ` END_${token}`, token), null);
  assert.equal(parseReply(`${json} END_${token}`, "OTHER"), null);
});
