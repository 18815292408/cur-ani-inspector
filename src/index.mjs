/**
 * cur-ani-inspector — Zero-dependency binary parser and Windows 11 HiDPI scaling auditor
 * for Windows static (.cur / .ico) and animated (.ani RIFF ACON) cursor files.
 *
 * Benchmark reference: https://cursorhero.com/tools/cursor-dpi-benchmark
 */

export const WIN11_DPI_SCALES = [
  { scalePercent: 100, dpi: 96, commonDisplay: '1080p desktop (24")' },
  { scalePercent: 125, dpi: 120, commonDisplay: '1440p 27" / 1080p 14" laptop' },
  { scalePercent: 150, dpi: 144, commonDisplay: '1440p laptop / 4K 32" monitor' },
  { scalePercent: 175, dpi: 168, commonDisplay: '16" QHD+ / 4K 27" comfort' },
  { scalePercent: 200, dpi: 192, commonDisplay: '4K 27" desktop / Surface Pro' },
  { scalePercent: 225, dpi: 216, commonDisplay: '4K 15-16" creator laptop' },
  { scalePercent: 250, dpi: 240, commonDisplay: '4K 13-14" ultrabook / 5K display' },
];

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) {
    return { buffer: input, byteOffset: 0, byteLength: input.byteLength };
  }
  if (ArrayBuffer.isView(input)) {
    return { buffer: input.buffer, byteOffset: input.byteOffset, byteLength: input.byteLength };
  }
  throw new TypeError("Expected an ArrayBuffer, Buffer, or Uint8Array.");
}

function readAscii(view, offset, length) {
  let out = "";
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out;
}

function hasPngSignature(view, offset) {
  if (offset + 8 > view.byteLength) return false;
  for (let i = 0; i < 8; i++) {
    if (view.getUint8(offset + i) !== PNG_SIG[i]) return false;
  }
  return true;
}

export function parseIcoOrCurChunk(input, subOffset = 0, subLength = null) {
  const base = toArrayBuffer(input);
  const byteOffset = base.byteOffset + subOffset;
  const byteLength = subLength === null ? base.byteLength - subOffset : subLength;
  const warnings = [];

  if (byteLength < 6) {
    throw new Error("File is shorter than the 6-byte ICONDIR header.");
  }
  const view = new DataView(base.buffer, byteOffset, byteLength);
  const reserved = view.getUint16(0, true);
  const resType = view.getUint16(2, true);
  const count = view.getUint16(4, true);

  if (reserved !== 0 || (resType !== 1 && resType !== 2)) {
    throw new Error(`Invalid ICONDIR signature (reserved=${reserved}, type=${resType}).`);
  }
  if (resType === 1) {
    warnings.push(
      "Header declares resource type 1 (.ico) instead of type 2 (.cur); hotspot fields contain color planes/bit depth rather than click coordinates.",
    );
  }
  if (count === 0) {
    warnings.push("ICONDIR contains 0 image entries.");
  }

  const layers = [];
  for (let i = 0; i < count; i++) {
    const entryPos = 6 + i * 16;
    if (entryPos + 16 > byteLength) {
      warnings.push(`Truncated ICONDIRENTRY at index ${i}.`);
      break;
    }
    const rawW = view.getUint8(entryPos);
    const rawH = view.getUint8(entryPos + 1);
    const colorCount = view.getUint8(entryPos + 2);
    const hotspotX = view.getUint16(entryPos + 4, true);
    const hotspotY = view.getUint16(entryPos + 6, true);
    const bytesInRes = view.getUint32(entryPos + 8, true);
    const imageOffset = view.getUint32(entryPos + 12, true);

    let width = rawW === 0 ? 256 : rawW;
    let height = rawH === 0 ? 256 : rawH;
    let encoding = "unknown";
    let bitCount = null;

    if (imageOffset + 24 <= byteLength && hasPngSignature(view, imageOffset)) {
      encoding = "png";
      const ihdrW = view.getUint32(imageOffset + 16, false);
      const ihdrH = view.getUint32(imageOffset + 20, false);
      const depth = view.getUint8(imageOffset + 24);
      if (ihdrW > 0 && ihdrW <= 1024) width = ihdrW;
      if (ihdrH > 0 && ihdrH <= 1024) height = ihdrH;
      bitCount = depth * 4;
    } else if (imageOffset + 16 <= byteLength) {
      const dibHeaderSize = view.getUint32(imageOffset, true);
      if (dibHeaderSize >= 40) {
        encoding = "bmp-dib";
        const dibW = view.getInt32(imageOffset + 4, true);
        const dibH = view.getInt32(imageOffset + 8, true);
        bitCount = view.getUint16(imageOffset + 14, true);
        if (dibW > 0 && dibW <= 512) width = dibW;
        if (dibH > 0 && dibH <= 1024) height = Math.floor(dibH / 2);
      }
    } else {
      warnings.push(`Layer #${i + 1} payload offset (${imageOffset}) exceeds file size (${byteLength}).`);
    }

    if (resType === 2 && (hotspotX > width || hotspotY > height)) {
      warnings.push(
        `Layer #${i + 1} (${width}x${height}) has hotspot (${hotspotX}, ${hotspotY}) outside its canvas bounds.`,
      );
    }

    layers.push({
      index: i,
      width,
      height,
      colorCount,
      hotspotX,
      hotspotY,
      bytesInRes,
      imageOffset,
      encoding,
      bitCount,
    });
  }

  return { type: resType === 2 ? "cur" : "ico", layers, warnings };
}

export function parseCursorBuffer(input, fileName = "cursor.cur") {
  const { buffer, byteOffset, byteLength } = toArrayBuffer(input);
  if (byteLength < 6) {
    throw new Error("File is too small to be a valid .cur or .ani cursor.");
  }
  const view = new DataView(buffer, byteOffset, byteLength);
  const magic = readAscii(view, 0, 4);

  if (magic === "RIFF") {
    if (byteLength < 12 || readAscii(view, 8, 4) !== "ACON") {
      throw new Error("RIFF container is not an ACON Windows animated cursor (.ani).");
    }
    const warnings = [];
    const allLayers = [];
    let totalFrames = 0;
    let displaySteps = 0;
    let defaultJiffies = 6;
    const frameRatesJiffies = [];
    const sequenceOrder = [];
    let title;
    let author;

    const walkChunks = (start, end) => {
      let pos = start;
      while (pos + 8 <= end) {
        const chunkId = readAscii(view, pos, 4);
        const chunkSize = view.getUint32(pos + 4, true);
        const dataStart = pos + 8;
        const dataEnd = Math.min(end, dataStart + chunkSize);

        if (chunkId === "anih" && chunkSize >= 36) {
          totalFrames = view.getUint32(dataStart + 4, true);
          displaySteps = view.getUint32(dataStart + 8, true);
          defaultJiffies = view.getUint32(dataStart + 28, true) || 6;
        } else if (chunkId === "rate") {
          for (let p = dataStart; p + 4 <= dataEnd; p += 4) {
            frameRatesJiffies.push(view.getUint32(p, true));
          }
        } else if (chunkId === "seq ") {
          for (let p = dataStart; p + 4 <= dataEnd; p += 4) {
            sequenceOrder.push(view.getUint32(p, true));
          }
        } else if (chunkId === "LIST" && dataStart + 4 <= dataEnd) {
          const listType = readAscii(view, dataStart, 4);
          if (listType === "fram" || listType === "INFO") {
            walkChunks(dataStart + 4, dataEnd);
          }
        } else if (chunkId === "INAM") {
          title = readAscii(view, dataStart, chunkSize).trim() || undefined;
        } else if (chunkId === "IART") {
          author = readAscii(view, dataStart, chunkSize).trim() || undefined;
        } else if (chunkId === "icon" && chunkSize >= 6) {
          try {
            const parsedFrame = parseIcoOrCurChunk(new Uint8Array(buffer, byteOffset + dataStart, chunkSize));
            for (const l of parsedFrame.layers) {
              allLayers.push({ ...l, index: allLayers.length });
            }
            warnings.push(...parsedFrame.warnings);
          } catch (err) {
            warnings.push(`Skipped malformed icon frame at offset ${dataStart}: ${err.message}`);
          }
        }

        pos = dataStart + chunkSize + (chunkSize % 2);
      }
    };

    walkChunks(12, byteLength);
    const uniqueSizes = Array.from(new Set(allLayers.map((l) => Math.max(l.width, l.height)))).sort((a, b) => a - b);
    const effectiveJiffies = frameRatesJiffies[0] || defaultJiffies || 6;
    const defaultFrameMs = Math.round((effectiveJiffies * 1000) / 60);
    const approxFps = Number((60 / effectiveJiffies).toFixed(1));

    return {
      fileName,
      byteLength,
      container: "ani",
      layers: allLayers,
      uniqueSizes,
      ani: {
        totalFrames: totalFrames || allLayers.length,
        displaySteps: displaySteps || totalFrames || allLayers.length,
        defaultJiffies: effectiveJiffies,
        defaultFrameMs,
        approxFps,
        frameRatesJiffies,
        sequenceOrder,
        title,
        author,
      },
      warnings: Array.from(new Set(warnings)),
    };
  }

  const parsed = parseIcoOrCurChunk(input, 0, byteLength);
  const uniqueSizes = Array.from(new Set(parsed.layers.map((l) => Math.max(l.width, l.height)))).sort(
    (a, b) => a - b,
  );
  return {
    fileName,
    byteLength,
    container: parsed.type,
    layers: parsed.layers,
    uniqueSizes,
    warnings: parsed.warnings,
  };
}

export function pointerSliderMultiplier(pointerSizeSetting = 1) {
  const clamped = Math.max(1, Math.min(15, Math.round(pointerSizeSetting)));
  return 1 + (clamped - 1) * 0.5;
}

export function evaluateWindows11Scaling(uniqueSizes, pointerSizeSetting = 1) {
  const sorted = [...uniqueSizes].filter((n) => n > 0).sort((a, b) => a - b);
  const mult = pointerSliderMultiplier(pointerSizeSetting);

  return WIN11_DPI_SCALES.map(({ scalePercent, dpi }) => {
    const targetPx = Math.round(32 * (scalePercent / 100) * mult);
    if (sorted.length === 0) {
      return {
        scalePercent,
        dpi,
        pointerSizeSetting,
        targetPx,
        selectedLayerPx: null,
        scaleRatio: null,
        verdict: "upscale-blur",
        verdictLabel: "No valid frame",
      };
    }

    const exact = sorted.find((s) => s === targetPx);
    if (exact) {
      return {
        scalePercent,
        dpi,
        pointerSizeSetting,
        targetPx,
        selectedLayerPx: exact,
        scaleRatio: 1,
        verdict: "native",
        verdictLabel: "1:1 Native crisp",
      };
    }

    const larger = sorted.find((s) => s > targetPx);
    if (larger) {
      const ratio = Number((targetPx / larger).toFixed(2));
      return {
        scalePercent,
        dpi,
        pointerSizeSetting,
        targetPx,
        selectedLayerPx: larger,
        scaleRatio: ratio,
        verdict: "downsample",
        verdictLabel: "Supersampled sharp",
      };
    }

    const maxAvailable = sorted[sorted.length - 1];
    const upscale = Number((targetPx / maxAvailable).toFixed(2));
    return {
      scalePercent,
      dpi,
      pointerSizeSetting,
      targetPx,
      selectedLayerPx: maxAvailable,
      scaleRatio: upscale,
      verdict: "upscale-blur",
      verdictLabel: `${upscale}x bilinear blur`,
    };
  });
}

export function buildSampleCurBuffer(sizes, { resType = 2, hotspotOverride = null } = {}) {
  const count = sizes.length;
  const payloads = sizes.map((size) => {
    const xorBytes = size * size * 4;
    const andRowBytes = Math.ceil(size / 32) * 4;
    const andBytes = andRowBytes * size;
    const total = 40 + xorBytes + andBytes;
    const buf = new ArrayBuffer(total);
    const v = new DataView(buf);
    v.setUint32(0, 40, true);
    v.setInt32(4, size, true);
    v.setInt32(8, size * 2, true);
    v.setUint16(12, 1, true);
    v.setUint16(14, 32, true);
    v.setUint32(20, xorBytes + andBytes, true);
    return new Uint8Array(buf);
  });

  const headerBytes = 6 + count * 16;
  const totalBytes = headerBytes + payloads.reduce((acc, p) => acc + p.byteLength, 0);
  const out = new ArrayBuffer(totalBytes);
  const view = new DataView(out);
  const u8 = new Uint8Array(out);

  view.setUint16(0, 0, true);
  view.setUint16(2, resType, true);
  view.setUint16(4, count, true);

  let offset = headerBytes;
  sizes.forEach((size, idx) => {
    const pos = 6 + idx * 16;
    const payload = payloads[idx];
    const hx = hotspotOverride ? hotspotOverride[0] : Math.max(2, Math.round(size * 0.125));
    const hy = hotspotOverride ? hotspotOverride[1] : Math.max(2, Math.round(size * 0.125));
    view.setUint8(pos, size >= 256 ? 0 : size);
    view.setUint8(pos + 1, size >= 256 ? 0 : size);
    view.setUint8(pos + 2, 0);
    view.setUint8(pos + 3, 0);
    view.setUint16(pos + 4, hx, true);
    view.setUint16(pos + 6, hy, true);
    view.setUint32(pos + 8, payload.byteLength, true);
    view.setUint32(pos + 12, offset, true);
    u8.set(payload, offset);
    offset += payload.byteLength;
  });

  return out;
}

export function buildSampleAniBuffer(frameSizesList = [[32, 64], [32, 64]], jiffyRate = 5) {
  const frames = frameSizesList.map((sizes) => new Uint8Array(buildSampleCurBuffer(sizes)));
  const iconChunks = frames.map((f) => {
    const pad = f.byteLength % 2;
    const chunk = new Uint8Array(8 + f.byteLength + pad);
    const dv = new DataView(chunk.buffer);
    chunk.set([0x69, 0x63, 0x6f, 0x6e], 0); // 'icon'
    dv.setUint32(4, f.byteLength, true);
    chunk.set(f, 8);
    return chunk;
  });

  const framPayloadLen = 4 + iconChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const anihChunkLen = 8 + 36;
  const listChunkLen = 8 + framPayloadLen;
  const riffPayloadLen = 4 + anihChunkLen + listChunkLen;
  const total = 8 + riffPayloadLen;

  const out = new ArrayBuffer(total);
  const u8 = new Uint8Array(out);
  const dv = new DataView(out);

  const writeTag = (off, tag) => {
    for (let i = 0; i < 4; i++) u8[off + i] = tag.charCodeAt(i);
  };

  writeTag(0, "RIFF");
  dv.setUint32(4, riffPayloadLen, true);
  writeTag(8, "ACON");

  writeTag(12, "anih");
  dv.setUint32(16, 36, true);
  dv.setUint32(20, 36, true); // cbSize
  dv.setUint32(24, frames.length, true); // cFrames
  dv.setUint32(28, frames.length, true); // cSteps
  dv.setUint32(48, jiffyRate, true); // iDispRate
  dv.setUint32(52, 1, true); // bfAttributes (AF_ICON)

  const listStart = 12 + anihChunkLen;
  writeTag(listStart, "LIST");
  dv.setUint32(listStart + 4, framPayloadLen, true);
  writeTag(listStart + 8, "fram");

  let cursor = listStart + 12;
  for (const ic of iconChunks) {
    u8.set(ic, cursor);
    cursor += ic.byteLength;
  }

  return out;
}
