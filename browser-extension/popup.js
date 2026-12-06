(function () {
  "use strict";

  var dropzone = document.getElementById("dropzone");
  var input = document.getElementById("file-input");
  var report = document.getElementById("report");
  var verdictEl = document.getElementById("verdict");
  var metaGrid = document.getElementById("meta-grid");
  var tbody = document.getElementById("frame-tbody");
  var dpiPills = document.getElementById("dpi-pills");

  function readAscii(dv, offset, len) {
    var out = "";
    for (var i = 0; i < len && offset + i < dv.byteLength; i++) {
      out += String.fromCharCode(dv.getUint8(offset + i));
    }
    return out;
  }

  function parseIcoOrCur(buf, baseOffset, byteLen) {
    var dv = new DataView(buf, baseOffset, byteLen);
    if (byteLen < 6) throw new Error("Truncated ICO/CUR header (< 6 bytes)");
    var reserved = dv.getUint16(0, true);
    var type = dv.getUint16(2, true);
    var count = dv.getUint16(4, true);
    if (reserved !== 0 || (type !== 1 && type !== 2) || count === 0 || count > 256) {
      throw new Error("Invalid ICONDIR signature (expected .cur type=2 or .ico type=1)");
    }
    var entries = [];
    for (var i = 0; i < count; i++) {
      var off = 6 + i * 16;
      if (off + 16 > byteLen) break;
      var w = dv.getUint8(off) || 256;
      var h = dv.getUint8(off + 1) || 256;
      var xHot = dv.getUint16(off + 4, true);
      var yHot = dv.getUint16(off + 6, true);
      var bytesInRes = dv.getUint32(off + 8, true);
      var imgOff = dv.getUint32(off + 12, true);
      var isPng = false;
      if (imgOff + 4 <= byteLen) {
        isPng = dv.getUint8(imgOff) === 0x89 && dv.getUint8(imgOff + 1) === 0x50;
      }
      entries.push({
        width: w,
        height: h,
        hotspotX: type === 2 ? xHot : 0,
        hotspotY: type === 2 ? yHot : 0,
        bytes: bytesInRes,
        encoding: isPng ? "PNG" : "BMP/DIB",
        outOfBounds: type === 2 && (xHot >= w || yHot >= h)
      });
    }
    return { format: type === 2 ? "CUR" : "ICO", entries: entries };
  }

  function inspectBuffer(buf) {
    var dv = new DataView(buf);
    if (buf.byteLength >= 12 && readAscii(dv, 0, 4) === "RIFF" && readAscii(dv, 8, 4) === "ACON") {
      var pos = 12;
      var frames = [];
      while (pos + 8 <= buf.byteLength) {
        var id = readAscii(dv, pos, 4);
        var sz = dv.getUint32(pos + 4, true);
        var dataStart = pos + 8;
        if (id === "LIST" && pos + 12 <= buf.byteLength && readAscii(dv, pos + 8, 4) === "fram") {
          var sub = pos + 12;
          var end = Math.min(buf.byteLength, dataStart + sz);
          while (sub + 8 <= end) {
            var sid = readAscii(dv, sub, 4);
            var ssz = dv.getUint32(sub + 4, true);
            if (sid === "icon" && sub + 8 + ssz <= buf.byteLength) {
              var parsed = parseIcoOrCur(buf, sub + 8, ssz);
              frames = frames.concat(parsed.entries);
            }
            sub += 8 + ssz + (ssz % 2);
          }
        }
        pos = dataStart + sz + (sz % 2);
      }
      return { format: "ANI (RIFF ACON)", entries: frames };
    }
    return parseIcoOrCur(buf, 0, buf.byteLength);
  }

  function renderResult(file, res) {
    report.hidden = false;
    var sizes = res.entries.map(function (e) { return e.width; });
    var maxW = sizes.length ? Math.max.apply(null, sizes) : 0;
    var hasMulti = maxW >= 48 && sizes.indexOf(32) !== -1;
    var badHotspot = res.entries.some(function (e) { return e.outOfBounds; });

    if (badHotspot) {
      verdictEl.className = "verdict err";
      verdictEl.textContent = "Hotspot out of bounds detected — click target will feel offset in Windows 11.";
    } else if (hasMulti || maxW >= 64) {
      verdictEl.className = "verdict ok";
      verdictEl.textContent = "HiDPI Ready — crisp across Windows 11 125%–200% scaling.";
    } else {
      verdictEl.className = "verdict warn";
      verdictEl.textContent = "Single 32×32 layer only — DWM bilinear upscaling will blur on 150%+ 4K displays.";
    }

    metaGrid.innerHTML = "";
    [
      ["Format", res.format],
      ["Layers / Frames", String(res.entries.length)],
      ["Max Layer", maxW ? maxW + "×" + maxW + " px" : "—"]
    ].forEach(function (pair) {
      var card = document.createElement("div");
      card.className = "meta-card";
      var sm = document.createElement("small");
      sm.textContent = pair[0];
      var st = document.createElement("strong");
      st.textContent = pair[1];
      card.appendChild(sm);
      card.appendChild(st);
      metaGrid.appendChild(card);
    });

    tbody.innerHTML = "";
    res.entries.slice(0, 8).forEach(function (e, idx) {
      var tr = document.createElement("tr");
      [
        String(idx + 1),
        e.width + "×" + e.height,
        "(" + e.hotspotX + ", " + e.hotspotY + ")" + (e.outOfBounds ? " !" : ""),
        e.encoding + " · " + e.bytes + " B"
      ].forEach(function (val) {
        var td = document.createElement("td");
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    dpiPills.innerHTML = "";
    [
      { scale: "100% (32px)", need: 32 },
      { scale: "150% (48px)", need: 48 },
      { scale: "200% (64px)", need: 64 }
    ].forEach(function (d) {
      var span = document.createElement("span");
      var sharp = maxW >= d.need;
      span.className = "pill " + (sharp ? "sharp" : "blur");
      span.textContent = d.scale + (sharp ? " Sharp" : " Upscaled");
      dpiPills.appendChild(span);
    });
  }

  function handleFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var res = inspectBuffer(reader.result);
        renderResult(file, res);
      } catch (err) {
        report.hidden = false;
        verdictEl.className = "verdict err";
        verdictEl.textContent = err.message || "Unsupported cursor binary";
        metaGrid.innerHTML = "";
        tbody.innerHTML = "";
        dpiPills.innerHTML = "";
      }
    };
    reader.readAsArrayBuffer(file);
  }

  input.addEventListener("change", function () {
    if (input.files && input.files[0]) handleFile(input.files[0]);
  });
  dropzone.addEventListener("dragover", function (e) {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", function () {
    dropzone.classList.remove("dragover");
  });
  dropzone.addEventListener("drop", function (e) {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  });
})();
