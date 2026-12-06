import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runCli } from "../bin/cli.mjs";
import {
  buildSampleAniBuffer,
  buildSampleCurBuffer,
  evaluateWindows11Scaling,
  parseCursorBuffer,
} from "../src/index.mjs";

test("parses multi-DPI .cur binary headers and passes 4K scaling", () => {
  const buf = buildSampleCurBuffer([32, 48, 64, 96]);
  const parsed = parseCursorBuffer(buf, "hidpi.cur");
  assert.equal(parsed.container, "cur");
  assert.deepEqual(parsed.uniqueSizes, [32, 48, 64, 96]);
  assert.equal(parsed.layers.length, 4);
  assert.equal(parsed.warnings.length, 0);

  const scaling = evaluateWindows11Scaling(parsed.uniqueSizes, 1);
  assert.equal(scaling.find((s) => s.scalePercent === 200).verdict, "native");
  assert.equal(scaling.find((s) => s.scalePercent === 125).verdict, "downsample");
});

test("detects mislabeled .ico headers and out-of-bounds hotspots", () => {
  const icoBuf = buildSampleCurBuffer([32], { resType: 1 });
  const parsedIco = parseCursorBuffer(icoBuf, "renamed.cur");
  assert.equal(parsedIco.container, "ico");
  assert.ok(parsedIco.warnings.some((w) => w.includes("resource type 1")));

  const badHotspot = buildSampleCurBuffer([32], { hotspotOverride: [48, 10] });
  const parsedHotspot = parseCursorBuffer(badHotspot, "bad-hotspot.cur");
  assert.ok(parsedHotspot.warnings.some((w) => w.includes("outside its canvas bounds")));
});

test("parses RIFF ACON .ani animated cursors and frame rates", () => {
  const aniBuf = buildSampleAniBuffer([[32, 64], [32, 64], [32, 64]], 6);
  const parsed = parseCursorBuffer(aniBuf, "spinner.ani");
  assert.equal(parsed.container, "ani");
  assert.equal(parsed.ani.totalFrames, 3);
  assert.equal(parsed.ani.defaultJiffies, 6);
  assert.equal(parsed.ani.approxFps, 10);
  assert.deepEqual(parsed.uniqueSizes, [32, 64]);
});

test("CLI --strict-4k passes multi-DPI .cur and rejects 32px-only .cur", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cur-ani-test-"));
  const hidpiPath = path.join(tmpDir, "hidpi.cur");
  const legacyPath = path.join(tmpDir, "legacy32.cur");
  fs.writeFileSync(hidpiPath, new Uint8Array(buildSampleCurBuffer([32, 48, 64])));
  fs.writeFileSync(legacyPath, new Uint8Array(buildSampleCurBuffer([32])));

  assert.equal(runCli([hidpiPath, "--json", "--strict-4k"]), 0);
  assert.equal(runCli([legacyPath, "--json", "--strict-4k"]), 1);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
