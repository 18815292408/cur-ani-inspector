#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { evaluateWindows11Scaling, parseCursorBuffer } from "../src/index.mjs";

function printHelp() {
  console.log(`cur-ani-inspector — Audit Windows .cur / .ani cursor headers, hotspots & HiDPI scaling

Usage:
  cur-ani-inspector <file.cur|file.ani> [more-files...] [--json] [--strict-4k]

Options:
  --json        Emit machine-readable JSON array
  --strict-4k   Exit with code 1 if any file blurs at 200% (4K) scaling or has header warnings
  -h, --help    Show this help

Reference benchmark: https://cursorhero.com/tools/cursor-dpi-benchmark`);
}

export function runCli(argv = process.argv.slice(2)) {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    printHelp();
    return 0;
  }

  const asJson = argv.includes("--json");
  const strict4k = argv.includes("--strict-4k");
  const files = argv.filter((arg) => !arg.startsWith("-"));

  if (files.length === 0) {
    console.error("Error: provide at least one .cur, .ani, or .ico file path.");
    return 2;
  }

  const reports = [];
  let hasStrictFailure = false;

  for (const filePath of files) {
    const buf = fs.readFileSync(filePath);
    const parsed = parseCursorBuffer(buf, path.basename(filePath));
    const scaling = evaluateWindows11Scaling(parsed.uniqueSizes, 1);
    const scale200 = scaling.find((s) => s.scalePercent === 200);
    const passes4k = Boolean(
      parsed.container !== "ico" &&
      parsed.warnings.length === 0 &&
      scale200 &&
      scale200.verdict !== "upscale-blur",
    );

    if (strict4k && !passes4k) {
      hasStrictFailure = true;
    }

    reports.push({ ...parsed, path: filePath, passes4k, scaling });
  }

  if (asJson) {
    console.log(JSON.stringify(reports, null, 2));
    return hasStrictFailure ? 1 : 0;
  }

  for (const rep of reports) {
    console.log(`\n=== ${rep.fileName} (.${rep.container}, ${rep.byteLength} bytes) ===`);
    console.log(`Embedded sizes: ${rep.uniqueSizes.map((s) => `${s}px`).join(", ") || "none"}`);
    if (rep.ani) {
      console.log(
        `Animation: ${rep.ani.totalFrames} frames, ${rep.ani.defaultJiffies} jiffies (${rep.ani.defaultFrameMs} ms / ~${rep.ani.approxFps} fps)`,
      );
    }
    for (const l of rep.layers.slice(0, 8)) {
      console.log(
        `  Layer #${l.index + 1}: ${l.width}x${l.height} px | ${l.encoding} | hotspot=(${l.hotspotX}, ${l.hotspotY}) | ${l.bytesInRes} B`,
      );
    }
    for (const s of rep.scaling) {
      if ([100, 125, 150, 200].includes(s.scalePercent)) {
        console.log(`  Win11 ${String(s.scalePercent).padStart(3)}% (${s.targetPx}px): ${s.verdictLabel}`);
      }
    }
    for (const w of rep.warnings) {
      console.log(`  [WARN] ${w}`);
    }
  }

  return hasStrictFailure ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(runCli());
}
