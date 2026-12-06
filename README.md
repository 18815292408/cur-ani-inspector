# cur-ani-inspector

Zero-dependency binary parser, hotspot validator, and Windows 11 HiDPI crispness auditor for static `.cur` / `.ico` and animated RIFF `ACON` `.ani` cursor files.

Interactive browser version & full Windows 11 DWM scaling benchmark:
**[https://cursorhero.com/tools/cursor-dpi-benchmark](https://cursorhero.com/tools/cursor-dpi-benchmark)**

## Why this exists

Legacy `.cur` and `.ani` cursor packs embed a single `32×32` bitmap authored for 96 DPI displays. On Windows 11 at **150% (1440p)** or **200% (4K)** display scaling, Desktop Window Manager (DWM) stretches `32×32` cursors using bilinear interpolation rather than integer nearest-neighbor scaling, softening 1 px outlines and shifting visual click precision.

 Additionally, many "cursor converters" simply rename `.ico` (`idType = 1`) files to `.cur` (`idType = 2`), causing Windows to misread color planes (`1`) and bit depth (`32`) as `hotspot = (1, 32)`.

`cur-ani-inspector` audits binary cursor headers in CI or from the terminal with **zero dependencies**.

| Windows 11 Scale | Effective DPI | Target Box (Size 1) | `32px`-Only `.cur` | Recommended Layers |
| --- | --- | --- | --- | --- |
| 100% | 96 DPI | `32 × 32 px` | 1:1 Native crisp | `32 px` |
| 125% | 120 DPI | `40 × 40 px` | `1.25×` bilinear blur | `32, 48 px` |
| 150% | 144 DPI | `48 × 48 px` | `1.50×` bilinear blur | `32, 48 px` |
| 175% | 168 DPI | `56 × 56 px` | `1.75×` bilinear blur | `32, 48, 64 px` |
| 200% (4K std) | 192 DPI | `64 × 64 px` | `2.00×` bilinear blur | `32, 48, 64 px` |
| 225%–250% | 216–240 DPI | `72–80 px` | `2.25×–2.50×` blur | `32, 48, 64, 96 px` |

## CLI Usage

```bash
npx cur-ani-inspector ./cursors/*.cur ./cursors/*.ani

# Fail CI if any cursor blurs at 200% (4K) scaling or uses a mislabeled .ico header:
npx cur-ani-inspector ./cursors/*.cur --strict-4k

# Emit JSON for automated build pipelines:
npx cur-ani-inspector ./pointer.cur --json
```

## Programmatic API (Node.js >= 18 & Modern Browsers)

```js
import fs from "node:fs";
import { parseCursorBuffer, evaluateWindows11Scaling } from "cur-ani-inspector";

const parsed = parseCursorBuffer(fs.readFileSync("./pointer.cur"), "pointer.cur");
console.log(parsed.container, parsed.uniqueSizes, parsed.layers);

const win11Report = evaluateWindows11Scaling(parsed.uniqueSizes, 1);
console.log(win11Report);
```

## Related Tools

- **[Windows 11 Cursor Size & DPI Benchmark](https://cursorhero.com/tools/cursor-dpi-benchmark)** — Live browser `.cur` / `.ani` inspector & 4× DWM pixel loupe
- **[PNG to Multi-Size `.cur` Converter](https://cursorhero.com/image-to-cursor)** — Free browser converter that outputs `32 + 48 + 64 px` `.cur` files with scaled hotspots

## License

MIT
