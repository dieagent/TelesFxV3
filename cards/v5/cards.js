
(function () {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const fmtPrice = (n) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function brandFooter(brand, { style = "glass", showDisclaimer = false, compact = false } = {}) {
    const disc = showDisclaimer && brand.disclaimer
      ? `<div class="disclaimer-line">${esc(brand.disclaimer)}</div>`
      : "";
    return `
      <div style="position:relative; z-index:25; width:100%;">
        <div class="footer-bar ${style === "minimal" ? "minimal" : ""}" style="${compact ? "padding:11px 18px;" : ""}">
          <div class="brand-mark">
            <span class="logo-sq">T</span>
            <span>${esc(brand.name)} <span class="fx">${esc(brand.suffix)}</span></span>
          </div>
          <div class="brand-domain">${esc(brand.domain)}</div>
        </div>
        ${disc}
      </div>
    `;
  }

  function sampleTag(brand) {
    return brand.sample ? `<span class="sample-tag">${esc(brand.sampleLabel || "SAMPLE DATA")}</span>` : "";
  }

  function litCells(tone = "mint") {
    const cls = tone === "gold" ? "gold" : tone === "red" ? "red" : "";
    const coords = [
      [128, 64, 64, 64], [384, 128, 64, 64], [768, 64, 64, 64],
      [1024, 192, 64, 64], [256, 320, 64, 64], [896, 384, 64, 64],
      [64, 448, 64, 64], [640, 256, 64, 64]
    ];
    return coords.map(([x, y, w, h]) =>
      `<div class="lit-cell ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;"></div>`
    ).join("");
  }

  // Smooth Catmull-Rom to Cubic Bezier SVG path
  function smoothPath(pts) {
    if (pts.length < 2) return "";
    let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
      const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
      const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
      const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  }

  function svgNeonCurve({
    series, width, height,
    color = "#34F5A4", coreColor = "#E6FFF4",
    strokeWidth = 4, fillTop = 0.28,
    pad = { top: 36, right: 32, bottom: 32, left: 24 },
    orbIndex = null, orbRadius = 11,
    refLines = [], tooltips = [], zigzag = false, idSuffix = "c"
  }) {
    const vals = [...series, ...refLines.map(r => r.value)];
    let min = Math.min(...vals), max = Math.max(...vals);
    const span = (max - min) || 1;
    min -= span * 0.12; max += span * 0.14;

    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const xAt = (i) => pad.left + (i / Math.max(1, series.length - 1)) * plotW;
    const yAt = (v) => pad.top + (1 - (v - min) / (max - min)) * plotH;

    const pts = series.map((v, i) => [xAt(i), yAt(v)]);
    const lineD = zigzag
      ? pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ")
      : smoothPath(pts);
    const areaD = `${lineD} L ${pts[pts.length - 1][0].toFixed(1)} ${(height - pad.bottom).toFixed(1)} L ${pts[0][0].toFixed(1)} ${(height - pad.bottom).toFixed(1)} Z`;

    const refsSvg = refLines.map((r) => {
      const y = yAt(r.value);
      const rc = r.color || "rgba(255,255,255,0.35)";
      const alignRight = r.align !== "left";
      const pillW = (r.label.length * 7.8) + 22;
      const pillX = alignRight ? width - pad.right - pillW : pad.left + 8;
      const pillY = r.offsetY != null ? y + r.offsetY : y - 28;
      return `
        <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"
              stroke="${rc}" stroke-width="1.2" stroke-dasharray="5 5" opacity="0.65"/>
        <rect x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="24" rx="12"
              fill="rgba(7,10,12,0.88)" stroke="${rc}" stroke-width="1"/>
        <text x="${(pillX + pillW / 2).toFixed(1)}" y="${(pillY + 16).toFixed(1)}" text-anchor="middle"
              fill="#F5F7FA" font-family="GeistMono" font-size="11.5" font-weight="600">${esc(r.label)}</text>
      `;
    }).join("");

    const tipsSvg = tooltips.map((t) => {
      const idx = Math.max(0, Math.min(series.length - 1, t.index));
      const [px, py] = pts[idx];
      const tc = t.color || color;
      const boxW = Math.max(120, t.label.length * 8.2 + 34);
      let bx = px - boxW / 2;
      bx = Math.max(pad.left + 4, Math.min(width - pad.right - boxW - 4, bx));
      const above = t.above !== false;
      const by = above ? Math.max(8, py - 58) : Math.min(height - 40, py + 26);
      const lineY2 = above ? by + 30 : by;
      return `
        <line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${px.toFixed(1)}" y2="${(height - pad.bottom).toFixed(1)}"
              stroke="${tc}" stroke-width="1.2" opacity="0.35"/>
        <line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${px.toFixed(1)}" y2="${lineY2.toFixed(1)}"
              stroke="${tc}" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.75"/>
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="${tc}" filter="url(#glow-${idSuffix})"/>
        <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.5" fill="#FFFFFF"/>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${boxW.toFixed(1)}" height="30" rx="10"
              fill="rgba(8,12,14,0.88)" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>
        <circle cx="${(bx + 15).toFixed(1)}" cy="${(by + 15).toFixed(1)}" r="3.5" fill="${tc}"/>
        <text x="${(bx + 26).toFixed(1)}" y="${(by + 19).toFixed(1)}" fill="#F5F7FA"
              font-family="GeistMono" font-size="12" font-weight="600">${esc(t.label)}</text>
      `;
    }).join("");

    let orbSvg = "";
    if (orbIndex !== null && orbIndex >= 0 && orbIndex < pts.length) {
      const [ox, oy] = pts[orbIndex];
      orbSvg = `
        <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="${(orbRadius * 2.4).toFixed(1)}" fill="${color}" opacity="0.22" filter="url(#glow-${idSuffix})"/>
        <circle cx="${ox.toFixed(1)}" cy="${oy.toFixed(1)}" r="${orbRadius}" fill="url(#orb-${idSuffix})" stroke="rgba(255,255,255,0.65)" stroke-width="1.2"/>
        <ellipse cx="${(ox - orbRadius * 0.28).toFixed(1)}" cy="${(oy - orbRadius * 0.32).toFixed(1)}" rx="${(orbRadius * 0.34).toFixed(1)}" ry="${(orbRadius * 0.2).toFixed(1)}" fill="#FFFFFF" opacity="0.9"/>
      `;
    }

    return `
      <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;overflow:visible;">
        <defs>
          <filter id="glow-${idSuffix}" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="8" result="b1"/>
            <feMerge><feMergeNode in="b1"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
          <linearGradient id="area-${idSuffix}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="${fillTop}"/>
            <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
          </linearGradient>
          <radialGradient id="orb-${idSuffix}" cx="35%" cy="30%" r="68%">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="45%" stop-color="${coreColor}"/>
            <stop offset="100%" stop-color="${color}"/>
          </radialGradient>
        </defs>
        ${fillTop > 0 ? `<path d="${areaD}" fill="url(#area-${idSuffix})"/>` : ""}
        ${refsSvg}
        <path d="${lineD}" fill="none" stroke="${color}" stroke-width="${strokeWidth * 2.2}" stroke-linecap="round" stroke-linejoin="round" opacity="0.34" filter="url(#glow-${idSuffix})"/>
        <path d="${lineD}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${lineD}" fill="none" stroke="${coreColor}" stroke-width="${Math.max(1.2, strokeWidth * 0.42)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
        ${tipsSvg}
        ${orbSvg}
      </svg>
    `;
  }

  function svgCandles({
    candles, width, height,
    entryLow = null, entryHigh = null, stopLoss = null, targets = [],
    annotations = [], pad = { top: 24, right: 118, bottom: 26, left: 18 },
    showSmoothLine = false, idSuffix = "k"
  }) {
    const highs = candles.map(c => c.h);
    const lows = candles.map(c => c.l);
    if (entryLow != null) lows.push(entryLow);
    if (entryHigh != null) highs.push(entryHigh);
    if (stopLoss != null) lows.push(stopLoss);
    for (const t of targets) highs.push(t);

    let min = Math.min(...lows), max = Math.max(...highs);
    const span = (max - min) || 1;
    min -= span * 0.08; max += span * 0.08;

    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const yAt = (v) => pad.top + (1 - (v - min) / (max - min)) * plotH;
    const candleSpanW = targets.length > 0 ? plotW * 0.76 : plotW;
    const step = candleSpanW / candles.length;
    const bodyW = Math.max(4, Math.min(14, step * 0.62));

    // Horizontal subtle grid
    let gridSvg = "";
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (plotH / 4) * i;
      gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>`;
    }

    // Entry zone + TradingView-style Reward/Risk shaded zones + projected breakout path
    let zoneSvg = "";
    if (entryLow != null && entryHigh != null) {
      const y1 = yAt(entryHigh), y2 = yAt(entryLow);
      if (targets.length > 0) {
        const yTop = yAt(Math.max(...targets));
        const projX0 = pad.left + (candles.length - 1) * step + step / 2;
        const projW = Math.max(40, width - pad.right - projX0);
        const lastC = candles[candles.length - 1].c;
        const pPts = [
          [projX0, yAt(lastC)],
          [projX0 + projW * 0.34, yAt(targets[0])],
          [projX0 + projW * 0.68, yAt(targets[Math.min(1, targets.length - 1)])],
          [width - pad.right - 8, yAt(targets[targets.length - 1])]
        ];
        const pPath = smoothPath(pPts);
        zoneSvg += `
          <rect x="${pad.left}" y="${yTop.toFixed(1)}" width="${plotW.toFixed(1)}" height="${Math.max(10, y1 - yTop).toFixed(1)}"
                fill="url(#rew-${idSuffix})"/>
          <path d="${pPath}" fill="none" stroke="#34F5A4" stroke-width="2.5" stroke-dasharray="6 5" opacity="0.88" filter="url(#kglow-${idSuffix})"/>
          ${pPts.slice(1).map(([px, py]) => `
            <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="#34F5A4" filter="url(#kglow-${idSuffix})"/>
            <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2" fill="#FFFFFF"/>
          `).join("")}
        `;
      }
      if (stopLoss != null) {
        const ySL = yAt(stopLoss);
        zoneSvg += `
          <rect x="${pad.left}" y="${y2.toFixed(1)}" width="${plotW.toFixed(1)}" height="${Math.max(8, ySL - y2).toFixed(1)}"
                fill="rgba(255,77,94,0.08)"/>
        `;
      }
      zoneSvg += `
        <rect x="${pad.left}" y="${y1.toFixed(1)}" width="${plotW.toFixed(1)}" height="${Math.max(8, y2 - y1).toFixed(1)}"
              fill="rgba(240,201,107,0.14)" stroke="rgba(240,201,107,0.42)" stroke-width="1" stroke-dasharray="4 4"/>
      `;
    }

    // Level rails with vertical de-collision
    const rawLevels = [];
    targets.forEach((t, i) => rawLevels.push({ y: yAt(t), label: `TP${i + 1} ${fmtPrice(t)}`, color: "#34F5A4" }));
    if (entryHigh != null && entryLow != null) {
      rawLevels.push({ y: yAt((entryHigh + entryLow) / 2), label: `ENTRY ${fmtPrice(entryLow)}`, color: "#F0C96B" });
    }
    if (stopLoss != null) rawLevels.push({ y: yAt(stopLoss), label: `SL ${fmtPrice(stopLoss)}`, color: "#FF4D5E" });
    rawLevels.sort((a, b) => a.y - b.y);
    const minGap = 24;
    for (let i = 1; i < rawLevels.length; i++) {
      if (rawLevels[i].y - rawLevels[i - 1].y < minGap) {
        rawLevels[i].labelY = rawLevels[i - 1].labelY != null ? rawLevels[i - 1].labelY + minGap : rawLevels[i - 1].y + minGap;
      } else {
        rawLevels[i].labelY = rawLevels[i].y;
      }
    }
    if (rawLevels[0]) rawLevels[0].labelY = rawLevels[0].y;

    const levelsSvg = rawLevels.map(lv => {
      const ly = Math.max(12, Math.min(height - 14, lv.labelY));
      return `
        <line x1="${pad.left}" y1="${lv.y.toFixed(1)}" x2="${width - pad.right}" y2="${lv.y.toFixed(1)}"
              stroke="${lv.color}" stroke-width="1.2" stroke-dasharray="4 4" opacity="0.72"/>
        <rect x="${(width - pad.right + 8).toFixed(1)}" y="${(ly - 10).toFixed(1)}" width="${(pad.right - 12).toFixed(1)}" height="21" rx="6"
              fill="rgba(10,14,16,0.92)" stroke="${lv.color}" stroke-width="1"/>
        <text x="${(width - pad.right + 14).toFixed(1)}" y="${(ly + 4).toFixed(1)}" fill="${lv.color}"
              font-family="GeistMono" font-size="10.5" font-weight="700">${esc(lv.label)}</text>
      `;
    }).join("");

    // Candles
    const candlesSvg = candles.map((c, i) => {
      const cx = pad.left + i * step + step / 2;
      const up = c.c >= c.o;
      const col = up ? "#34F5A4" : "#FF4D5E";
      const yH = yAt(c.h), yL = yAt(c.l), yO = yAt(c.o), yC = yAt(c.c);
      const top = Math.min(yO, yC), bh = Math.max(3, Math.abs(yC - yO));
      return `
        <line x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${col}" stroke-width="1.6" opacity="0.85"/>
        <rect x="${(cx - bodyW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bodyW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5"
              fill="${col}" stroke="${up ? "#B8FFE1" : "#FFB8C0"}" stroke-width="0.6"/>
      `;
    }).join("");

    // Optional glowing trend overlay
    let trendSvg = "";
    if (showSmoothLine) {
      const pts = candles.map((c, i) => [pad.left + i * step + step / 2, yAt(c.c)]);
      const d = smoothPath(pts);
      const last = pts[pts.length - 1];
      trendSvg = `
        <path d="${d}" fill="none" stroke="#F0C96B" stroke-width="2.4" opacity="0.85" filter="url(#kglow-${idSuffix})"/>
        <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="6" fill="#F0C96B" filter="url(#kglow-${idSuffix})"/>
        <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.8" fill="#FFFFFF"/>
      `;
    }

    // Annotations
    const annSvg = annotations.map((a) => {
      const i = Math.max(0, Math.min(candles.length - 1, a.index));
      const cx = pad.left + i * step + step / 2;
      const cy = yAt(candles[i].h);
      const bw = Math.max(92, a.label.length * 7.4 + 26);
      const bx = Math.max(pad.left, Math.min(width - pad.right - bw, cx - bw / 2));
      const by = Math.max(8, cy - 38);
      return `
        <line x1="${cx.toFixed(1)}" y1="${(by + 24).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy - 4).toFixed(1)}"
              stroke="#F0C96B" stroke-width="1" stroke-dasharray="3 3" opacity="0.8"/>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="24" rx="8"
              fill="rgba(12,14,18,0.9)" stroke="rgba(240,201,107,0.45)" stroke-width="1"/>
        <text x="${(bx + bw / 2).toFixed(1)}" y="${(by + 15.5).toFixed(1)}" text-anchor="middle" fill="#F7D98C"
              font-family="GeistMono" font-size="11" font-weight="600">${esc(a.label)}</text>
      `;
    }).join("");

    return `
      <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;overflow:visible;">
        <defs>
          <linearGradient id="rew-${idSuffix}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#34F5A4" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#34F5A4" stop-opacity="0.02"/>
          </linearGradient>
          <filter id="kglow-${idSuffix}" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        ${gridSvg}
        ${zoneSvg}
        ${levelsSvg}
        ${candlesSvg}
        ${trendSvg}
        ${annSvg}
      </svg>
    `;
  }

  // 3D Stepped Neon Bars (inspired by the 25% / 10% referral ref)
  function svgSteppedBars({ items, width, height }) {
    const maxVal = Math.max(...items.map(it => it.value), 1);
    const colW = (width - 40) / items.length;
    const baseY = height - 16;
    const maxBarH = height * 0.52;

    return `
      <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block;overflow:visible;">
        <defs>
          ${items.map((it, idx) => `
            <linearGradient id="sbar-${idx}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${it.color}" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="${it.color}" stop-opacity="0.01"/>
            </linearGradient>
          `).join("")}
        </defs>
        ${items.map((it, idx) => {
          const x = 20 + idx * colW + 14;
          const bw = colW - 28;
          const bh = Math.max(44, (it.value / maxVal) * maxBarH);
          const topY = baseY - bh;
          const bevelX = x + bw * 0.62;
          const dropY = topY + 22;
          const textY = topY - 76;
          return `
            <text x="${x}" y="${textY}" fill="${it.color}" font-family="InterTight" font-size="48" font-weight="600" letter-spacing="-0.03em">${esc(it.bigText)}</text>
            <text x="${x}" y="${textY + 24}" fill="rgba(255,255,255,0.68)" font-family="InterTight" font-size="16" font-weight="400">${esc(it.subText)}</text>
            <circle cx="${x + 4}" cy="${textY + 42}" r="4.5" fill="${it.color}"/>
            <line x1="${x + 4}" y1="${textY + 48}" x2="${x + 4}" y2="${topY}" stroke="${it.color}" stroke-width="1.4" stroke-dasharray="4 4" opacity="0.65"/>
            <polygon points="${x},${topY} ${bevelX},${topY} ${x + bw},${dropY} ${x + bw},${baseY} ${x},${baseY}" fill="url(#sbar-${idx})"/>
            <line x1="${bevelX}" y1="${topY}" x2="${bevelX}" y2="${baseY}" stroke="${it.color}" stroke-width="1" stroke-dasharray="3 4" opacity="0.35"/>
            <line x1="${x}" y1="${topY}" x2="${x}" y2="${baseY}" stroke="${it.color}" stroke-width="1" stroke-dasharray="3 4" opacity="0.4"/>
            <line x1="${x + bw}" y1="${dropY}" x2="${x + bw}" y2="${baseY}" stroke="${it.color}" stroke-width="1" stroke-dasharray="3 4" opacity="0.35"/>
            <polyline points="${x},${topY} ${bevelX},${topY} ${x + bw},${dropY}" fill="none" stroke="${it.color}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
          `;
        }).join("")}
      </svg>
    `;
  }

  // ==================== CARD RENDERERS (A, B, C) ====================

  function renderResult(card, brand, variant) {
    const isWin = card.tone === "win";
    const accent = isWin ? "#34F5A4" : "#FF4D5E";
    const core = isWin ? "#E8FFF5" : "#FFE0E4";
    const pillCls = isWin ? "mint" : "red";
    const txtCls = isWin ? "mint-text" : "red-text";
    const signVal = isWin ? `+${Math.abs(card.pips)}` : `-${Math.abs(card.pips)}`;
    const pctStr = `${isWin ? "+" : "-"}${Math.abs(card.percent).toFixed(2)}%`;

    if (variant === "A") {
      // CINEMATIC MASCOT STAGE (ScalpKing + Velovis glow)
      return `
        <div class="card ${isWin ? "bg-win-stage" : "bg-loss-stage"}" style="padding:36px 46px 24px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:420px;height:140px;right:60px;bottom:76px;background:${isWin ? "rgba(52,245,164,0.28)" : "rgba(255,77,94,0.34)"};"></div>

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <div style="display:flex;gap:10px;align-items:center;">
              <span class="pill ${pillCls}"><span class="dot ${pillCls}"></span>${esc(card.eyebrow)}</span>
              <span class="pill">${esc(card.symbol)} · ${esc(card.side)}</span>
              <span class="mono" style="font-size:13px;color:var(--muted);margin-left:6px;">${esc(card.signalId)}</span>
            </div>
            ${sampleTag(brand)}
          </div>

          <div style="display:grid;grid-template-columns:1.15fr 0.85fr;align-items:center;gap:18px;flex:1;position:relative;z-index:10;margin:8px 0;">
            <div style="display:flex;flex-direction:column;justify-content:center;">
              <div class="sora tnum ${txtCls}" style="font-size:128px;font-weight:700;line-height:0.92;letter-spacing:-0.04em;">${signVal}</div>
              <div style="display:flex;align-items:baseline;gap:14px;margin-top:8px;">
                <span class="sora" style="font-size:32px;font-weight:600;">${esc(card.headline)} <span style="color:${accent};">${esc(card.headlineAccent)}</span></span>
                <span class="mono" style="font-size:16px;color:${accent};">${pctStr}</span>
              </div>
              <div class="mono" style="font-size:13px;color:var(--muted);margin-top:6px;">${esc(card.targetLabel)} · ${esc(card.timestamp)}</div>

              <div style="margin-top:16px;margin-left:-12px;">
                ${svgNeonCurve({
                  series: card.series, width: 650, height: 190,
                  color: accent, coreColor: core, strokeWidth: 3.5, fillTop: 0.25,
                  pad: { top: 24, right: 20, bottom: 16, left: 16 },
                  orbIndex: card.series.length - 1, orbRadius: 9,
                  refLines: [{ value: card.entry, label: `${card.entryLabel} ${fmtPrice(card.entry)}`, color: "rgba(255,255,255,0.45)", align: "left" }],
                  idSuffix: card.id + "A"
                })}
              </div>

              <div style="display:flex;gap:16px;margin-top:4px;">
                <div class="glass-tile" style="padding:10px 16px;">
                  <div class="mono" style="font-size:11px;color:var(--muted);">${esc(card.entryLabel)}</div>
                  <div class="mono" style="font-size:20px;font-weight:700;margin-top:2px;">${fmtPrice(card.entry)}</div>
                </div>
                <div class="glass-tile" style="padding:10px 16px;border-color:${isWin ? "rgba(52,245,164,0.35)" : "rgba(255,77,94,0.35)"};">
                  <div class="mono" style="font-size:11px;color:${accent};">${esc(card.exitLabel)}</div>
                  <div class="mono" style="font-size:20px;font-weight:700;color:${accent};margin-top:2px;">${fmtPrice(card.exit)}</div>
                </div>
                <div class="glass-tile" style="padding:10px 16px;">
                  <div class="mono" style="font-size:11px;color:var(--muted);">${isWin ? "R:R TARGET" : "RISK CAP"}</div>
                  <div class="mono" style="font-size:20px;font-weight:700;margin-top:2px;">${esc(isWin ? (card.rr || "1:4.0") : (card.riskR || "-1.0R"))}</div>
                </div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;position:relative;">
              <img src="${card.art}" class="char-drop" style="height:475px;max-width:460px;transform:translateY(8px);" />
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    if (variant === "B") {
      // EDITORIAL NEON MINIMAL (Velovis + ForexDrift + Risen)
      return `
        <div class="card ${isWin ? "bg-velovis-mint" : "bg-velovis-red"}" style="padding:36px 52px 24px; justify-content:space-between;">
          <div class="grain"></div>
          ${litCells(isWin ? "mint" : "red")}

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <div class="mono" style="font-size:13px;letter-spacing:0.14em;color:rgba(255,255,255,0.68);">
              ${esc(card.symbol)} · ${esc(card.side)} · ${esc(card.signalId)}
            </div>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:15;margin-top:-12px;">
            <div class="mono" style="font-size:15px;letter-spacing:0.16em;color:${accent};text-transform:uppercase;">
              ${esc(card.targetLabel)} ${isWin ? "↗" : "↘"}
            </div>
            <div class="tnum" style="font-family:'InterTight',sans-serif;font-size:148px;font-weight:300;line-height:0.94;letter-spacing:-0.045em;color:#FFFFFF;">
              ${signVal}<span style="font-size:44px;font-weight:400;color:${accent};margin-left:10px;">pips</span>
            </div>
          </div>

          <div style="position:relative;z-index:12;margin:-18px -52px -8px;">
            ${svgNeonCurve({
              series: card.series, width: 1280, height: 265,
              color: accent, coreColor: core, strokeWidth: 5.5, fillTop: 0.22,
              pad: { top: 48, right: 64, bottom: 26, left: 64 },
              orbIndex: Math.floor(card.series.length * 0.65), orbRadius: 15,
              tooltips: [
                { index: 2, label: `${card.entryLabel} ${fmtPrice(card.entry)}`, color: "#F0C96B", above: true },
                { index: card.series.length - 2, label: `${card.exitLabel} ${fmtPrice(card.exit)}`, color: accent, above: isWin }
              ],
              idSuffix: card.id + "B"
            })}
          </div>

          <div style="display:flex;justify-content:center;gap:14px;position:relative;z-index:15;margin-bottom:6px;">
            <span class="pill ${pillCls}">${esc(card.pill || card.note)}</span>
            <span class="pill">${pctStr} · ${esc(card.timestamp)}</span>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    // Variant C: GLASS FINTECH DASHBOARD (Balance card ref)
    return `
      <div class="card bg-bento-dark" style="padding:32px 40px 22px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <div style="display:flex;gap:10px;align-items:center;">
            <span class="pill ${pillCls}"><span class="dot ${pillCls}"></span>${esc(card.eyebrow)}</span>
            <span class="pill">${esc(card.symbol)} ${esc(card.side)}</span>
            <span class="mono" style="font-size:13px;color:var(--muted);">${esc(card.timestamp)}</span>
          </div>
          ${sampleTag(brand)}
        </div>

        <div style="display:grid;grid-template-columns:1.55fr 0.75fr;gap:22px;flex:1;margin:16px 0;position:relative;z-index:10;">
          <div class="glass-panel" style="padding:24px 26px;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
              <div>
                <div class="mono" style="font-size:12px;color:var(--muted);letter-spacing:0.12em;">CLOSED TRADE RESULT</div>
                <div style="display:flex;align-items:baseline;gap:14px;margin-top:4px;">
                  <span class="sora tnum" style="font-size:64px;font-weight:700;letter-spacing:-0.03em;color:${accent};">${signVal}</span>
                  <span class="sora" style="font-size:24px;color:rgba(255,255,255,0.85);">pips</span>
                  <span class="pill ${pillCls}" style="padding:5px 12px;font-size:12px;">${pctStr}</span>
                </div>
              </div>
              <span class="mono" style="font-size:13px;color:var(--muted);">${esc(card.signalId)}</span>
            </div>
            <div>
              ${svgNeonCurve({
                series: card.series, width: 720, height: 285,
                color: accent, coreColor: core, strokeWidth: 3.5, fillTop: 0.30,
                pad: { top: 28, right: 20, bottom: 18, left: 16 },
                orbIndex: card.series.length - 1, orbRadius: 10,
                refLines: [
                  { value: card.entry, label: `ENTRY ${fmtPrice(card.entry)}`, color: "rgba(240,201,107,0.7)", align: "left" },
                  { value: card.exit, label: `${card.targetLabel} ${fmtPrice(card.exit)}`, color: accent, align: "right" }
                ],
                idSuffix: card.id + "C"
              })}
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="glass-panel" style="padding:20px;display:flex;align-items:center;gap:16px;">
              <img src="${card.art}" class="char-drop" style="width:94px;height:110px;" />
              <div>
                <div class="mono" style="font-size:11px;color:${accent};letter-spacing:0.12em;">${esc(card.targetLabel)}</div>
                <div class="sora" style="font-size:22px;font-weight:700;margin-top:4px;">${esc(card.headline)} ${esc(card.headlineAccent)}</div>
                <div style="font-size:13px;color:var(--muted);margin-top:4px;">${esc(card.pill || card.note)}</div>
              </div>
            </div>
            <div class="glass-panel" style="padding:20px;flex:1;display:flex;flex-direction:column;justify-content:space-between;">
              <div class="mono" style="font-size:11px;color:var(--muted);letter-spacing:0.12em;">EXECUTION BREAKDOWN</div>
              <div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-soft);">
                <span style="color:var(--muted);font-size:14px;">${esc(card.entryLabel)}</span>
                <span class="mono" style="font-size:16px;font-weight:700;">${fmtPrice(card.entry)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-soft);">
                <span style="color:var(--muted);font-size:14px;">${esc(card.exitLabel)}</span>
                <span class="mono" style="font-size:16px;font-weight:700;color:${accent};">${fmtPrice(card.exit)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border-soft);">
                <span style="color:var(--muted);font-size:14px;">Outcome</span>
                <span class="mono" style="font-size:16px;font-weight:700;color:${accent};">${signVal} pips</span>
              </div>
              <div style="display:flex;justify-content:space-between;padding:10px 0 2px;">
                <span style="color:var(--muted);font-size:14px;">${isWin ? "Session" : "Risk Rule"}</span>
                <span class="mono" style="font-size:14px;font-weight:600;">${esc(isWin ? (card.session || "London / NY") : (card.riskR || "-1.0R"))}</span>
              </div>
            </div>
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
      </div>
    `;
  }

  function renderSignalNew(card, brand, variant) {
    const rr = ((card.targets[card.targets.length - 1] - card.entryHigh) / (card.entryLow - card.stopLoss)).toFixed(1);
    const rrStr = `1:${rr}`;

    if (variant === "A") {
      // CINEMATIC TACTICIAN STAGE
      return `
        <div class="card bg-win-stage" style="padding:32px 42px 22px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <div style="display:flex;gap:10px;align-items:center;">
              <span class="pill mint"><span class="dot mint"></span>${esc(card.eyebrow)}</span>
              <span class="pill gold">${esc(card.symbol)} · ${esc(card.status)}</span>
              <span class="mono" style="font-size:13px;color:var(--muted);">${esc(card.signalId)} · ${esc(card.session)}</span>
            </div>
            ${sampleTag(brand)}
          </div>

          <div style="display:grid;grid-template-columns:310px 1fr 220px;gap:20px;align-items:center;flex:1;margin:10px 0;position:relative;z-index:10;">
            <div style="display:flex;flex-direction:column;gap:12px;">
              <div>
                <div class="sora mint-text" style="font-size:74px;font-weight:800;line-height:0.95;letter-spacing:-0.04em;">${esc(card.side)}</div>
                <div class="mono" style="font-size:15px;color:var(--gold);margin-top:4px;">${esc(card.symbol)} · R:R ${rrStr} · ${card.confidence}% CONF</div>
              </div>
              <div class="glass-tile" style="border-color:rgba(240,201,107,0.35);">
                <div class="mono" style="font-size:11px;color:var(--gold);">ENTRY ZONE</div>
                <div class="mono" style="font-size:19px;font-weight:700;margin-top:3px;">${fmtPrice(card.entryLow)} – ${fmtPrice(card.entryHigh)}</div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                ${card.targets.map((t, i) => `
                  <div class="glass-tile" style="padding:10px 12px;">
                    <div class="mono" style="font-size:11px;color:var(--mint);">TP${i + 1}</div>
                    <div class="mono" style="font-size:16px;font-weight:700;margin-top:2px;">${fmtPrice(t)}</div>
                  </div>
                `).join("")}
                <div class="glass-tile" style="padding:10px 12px;border-color:rgba(255,77,94,0.38);">
                  <div class="mono" style="font-size:11px;color:var(--red);">STOP LOSS</div>
                  <div class="mono" style="font-size:16px;font-weight:700;color:var(--red);margin-top:2px;">${fmtPrice(card.stopLoss)}</div>
                </div>
              </div>
            </div>

            <div class="glass-panel" style="padding:16px 12px 10px 16px;">
              ${svgCandles({
                candles: card.candles, width: 610, height: 390,
                entryLow: card.entryLow, entryHigh: card.entryHigh,
                stopLoss: card.stopLoss, targets: card.targets,
                showSmoothLine: false, idSuffix: "snA"
              })}
            </div>

            <div style="display:flex;align-items:flex-end;justify-content:center;height:100%;">
              <img src="${card.art}" class="char-drop" style="height:385px;max-width:230px;" />
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    if (variant === "B") {
      // FOREXDRIFT NEON GRID EDITORIAL
      return `
        <div class="card bg-obsidian-grid" style="padding:32px 46px 22px; justify-content:space-between;">
          <div class="grain"></div>
          ${litCells("mint")}
          <div style="position:absolute;inset:0;background:radial-gradient(800px 420px at 65% 80%, rgba(52,245,164,0.18), transparent 65%);pointer-events:none;"></div>

          <div style="display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:10;">
            <div>
              <div style="display:flex;align-items:center;gap:14px;">
                <span class="sora" style="font-size:52px;font-weight:800;letter-spacing:-0.03em;">${esc(card.symbol)} <span class="mint-text">${esc(card.side)}</span></span>
                <span class="pill mint" style="font-size:14px;padding:9px 18px;">R:R ${rrStr} · ${card.confidence}% CONFIDENCE</span>
              </div>
              <div class="mono" style="font-size:13px;color:var(--muted);margin-top:4px;">${esc(card.eyebrow)} · ${esc(card.signalId)} · ENTRY ${fmtPrice(card.entryLow)}–${fmtPrice(card.entryHigh)} · SL ${fmtPrice(card.stopLoss)}</div>
            </div>
            ${sampleTag(brand)}
          </div>

          <div style="position:relative;z-index:10;margin:4px 0;">
            ${svgCandles({
              candles: card.candles, width: 1188, height: 425,
              entryLow: card.entryLow, entryHigh: card.entryHigh,
              stopLoss: card.stopLoss, targets: card.targets,
              pad: { top: 20, right: 132, bottom: 20, left: 16 },
              showSmoothLine: true, idSuffix: "snB"
            })}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    // Variant C: PRO TERMINAL BENTO TICKET
    return `
      <div class="card bg-bento-dark" style="padding:30px 40px 22px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <div style="display:flex;gap:10px;align-items:center;">
            <span class="pill mint"><span class="dot mint"></span>${esc(card.side)} ORDER TICKET</span>
            <span class="pill">${esc(card.symbol)}</span>
            <span class="pill gold">${esc(card.status)}</span>
          </div>
          ${sampleTag(brand)}
        </div>

        <div style="display:grid;grid-template-columns:390px 1fr;gap:22px;flex:1;margin:14px 0;position:relative;z-index:10;">
          <div class="glass-panel" style="padding:22px 24px;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;">
                <span class="sora" style="font-size:34px;font-weight:700;">${esc(card.symbol)}</span>
                <span class="pill mint" style="font-size:13px;">${esc(card.side)}</span>
              </div>
              <div class="mono" style="font-size:12px;color:var(--muted);margin-top:4px;">${esc(card.signalId)} · ${esc(card.timestamp)}</div>
            </div>

            <div style="display:flex;flex-direction:column;gap:8px;margin:10px 0;">
              <div style="display:flex;justify-content:space-between;padding:10px 14px;border-radius:12px;background:rgba(240,201,107,0.10);border:1px solid rgba(240,201,107,0.32);">
                <span class="mono" style="font-size:12px;color:var(--gold);">ENTRY ZONE</span>
                <span class="mono" style="font-size:15px;font-weight:700;">${fmtPrice(card.entryLow)} – ${fmtPrice(card.entryHigh)}</span>
              </div>
              ${card.targets.map((t, i) => `
                <div style="display:flex;justify-content:space-between;padding:9px 14px;border-radius:12px;background:rgba(52,245,164,0.06);border:1px solid rgba(52,245,164,0.22);">
                  <span class="mono" style="font-size:12px;color:var(--mint);">TARGET ${i + 1}</span>
                  <span class="mono" style="font-size:15px;font-weight:700;color:var(--mint);">${fmtPrice(t)}</span>
                </div>
              `).join("")}
              <div style="display:flex;justify-content:space-between;padding:9px 14px;border-radius:12px;background:rgba(255,77,94,0.08);border:1px solid rgba(255,77,94,0.28);">
                <span class="mono" style="font-size:12px;color:var(--red);">STOP LOSS</span>
                <span class="mono" style="font-size:15px;font-weight:700;color:var(--red);">${fmtPrice(card.stopLoss)}</span>
              </div>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;">
                <span class="mono" style="color:var(--muted);">CONFIDENCE SCORE</span>
                <span class="mono" style="color:var(--mint);font-weight:700;">${card.confidence}% · R:R ${rrStr}</span>
              </div>
              <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
                <div style="width:${card.confidence}%;height:100%;background:linear-gradient(90deg,#10B981,#34F5A4);border-radius:999px;"></div>
              </div>
            </div>
          </div>

          <div class="glass-panel" style="padding:18px 16px 12px 20px;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span class="mono" style="font-size:12px;color:var(--muted);">LIVE STRUCTURE · M15 CANDLES</span>
              <span class="mono" style="font-size:12px;color:var(--gold);">${esc(card.session)}</span>
            </div>
            ${svgCandles({
              candles: card.candles, width: 750, height: 410,
              entryLow: card.entryLow, entryHigh: card.entryHigh,
              stopLoss: card.stopLoss, targets: card.targets,
              pad: { top: 18, right: 124, bottom: 16, left: 12 },
              idSuffix: "snC"
            })}
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
      </div>
    `;
  }

  function renderLivePrice(card, brand, variant) {
    const chgPct = (((card.price - card.previousClose) / card.previousClose) * 100);
    const chgStr = `${chgPct >= 0 ? "+" : ""}${chgPct.toFixed(2)}%`;
    const closes = card.candles.map(c => c.c);

    if (variant === "A") {
      // CINEMATIC GOLD STAGE
      return `
        <div class="card bg-risen-gold" style="padding:32px 44px 22px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <div style="display:flex;gap:10px;align-items:center;">
              <span class="pill mint"><span class="dot mint"></span>${esc(card.status)}</span>
              <span class="pill gold">${esc(card.eyebrow)} · ${esc(card.symbol)}</span>
              <span class="mono" style="font-size:13px;color:var(--muted);">${esc(card.session)}</span>
            </div>
            ${sampleTag(brand)}
          </div>

          <div style="display:grid;grid-template-columns:1fr 250px;gap:18px;align-items:center;flex:1;position:relative;z-index:10;margin:8px 0;">
            <div>
              <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px;">
                <div>
                  <span class="sora tnum gold-text" style="font-size:88px;font-weight:700;letter-spacing:-0.04em;">$${fmtPrice(card.price)}</span>
                  <span class="pill mint" style="margin-left:14px;vertical-align:middle;">${chgStr}</span>
                </div>
                <div style="display:flex;gap:16px;">
                  <div><div class="mono" style="font-size:11px;color:var(--muted);">DAY HIGH</div><div class="mono" style="font-size:18px;font-weight:700;">${fmtPrice(card.high)}</div></div>
                  <div><div class="mono" style="font-size:11px;color:var(--muted);">DAY LOW</div><div class="mono" style="font-size:18px;font-weight:700;">${fmtPrice(card.low)}</div></div>
                </div>
              </div>
              <div class="glass-panel" style="padding:14px 10px 8px 14px;">
                ${svgCandles({
                  candles: card.candles, width: 890, height: 320,
                  annotations: card.annotations, showSmoothLine: true,
                  pad: { top: 36, right: 24, bottom: 18, left: 16 },
                  idSuffix: "lpA"
                })}
              </div>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;">
              <img src="${card.art}" class="char-drop" style="height:415px;max-width:250px;" />
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false, compact: true })}
        </div>
      `;
    }

    if (variant === "B") {
      // RISEN + VELOVIS EDITORIAL, RECOLORED TO RICH TRADING GREEN (colors from card.themeB)
      const t = card.themeB || {};
      const up = chgPct >= 0;
      const rgb = up ? t.accentRgb : t.downRgb;
      const line = up ? t.accentBright : t.down;
      const tip = up ? t.accent : t.down;
      return `
        <div class="card" style="padding:36px 52px 24px; justify-content:space-between; background: radial-gradient(1050px 520px at 50% 108%, rgba(${rgb}, 0.50), transparent 66%), radial-gradient(620px 380px at 88% 85%, rgba(${rgb}, 0.20), transparent 62%), linear-gradient(180deg, ${t.bgTop} 0%, ${t.bgMid} 55%, ${t.bgBottom} 100%);">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill" style="background:rgba(${rgb},0.13);border-color:rgba(${rgb},0.48);color:${t.accentSoft};box-shadow:0 0 24px rgba(${rgb},0.20);"><span class="dot" style="background:${line};box-shadow:0 0 10px ${line};"></span>${esc(card.symbol)} · ${esc(card.status)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:flex-end;position:relative;z-index:15;">
            <div>
              <div class="tnum chrome-text" style="font-family:'InterTight',sans-serif;font-size:132px;font-weight:400;line-height:0.92;letter-spacing:-0.045em;">$${fmtPrice(card.price)}</div>
              <div style="display:flex;gap:12px;align-items:center;margin-top:10px;">
                <span class="pill" style="background:rgba(${rgb},0.14);border-color:rgba(${rgb},0.5);color:${up ? t.accentSoft : "#FFB3BA"};">${up ? "▲" : "▼"} ${chgStr} ${esc(t.changeSuffix || "")}</span>
                <span class="mono" style="font-size:14px;color:rgba(255,255,255,0.68);">${esc(card.session)} · ${esc(card.timestamp)}</span>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:12px;color:var(--muted);">${esc(t.rangeLabel || "")}</div>
              <div class="mono" style="font-size:22px;font-weight:600;margin-top:4px;">${fmtPrice(card.low)} — <span style="color:${t.accentBright};">${fmtPrice(card.high)}</span></div>
            </div>
          </div>

          <div style="position:relative;z-index:12;margin:0 -52px;">
            ${svgNeonCurve({
              series: closes, width: 1280, height: 265,
              color: line, coreColor: t.core, strokeWidth: 4.5, fillTop: 0.26,
              pad: { top: 44, right: 60, bottom: 20, left: 60 },
              orbIndex: closes.length - 1, orbRadius: 13,
              tooltips: (card.annotations || []).map(a => ({ index: a.index, label: a.label, color: tip, above: true })),
              idSuffix: "lpB"
            })}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false, compact: true })}
        </div>
      `;
    }

    // Variant C: BALANCE CARD FINTECH DASHBOARD (dark balance card w/ 24H/7D toggles ref)
    return `
      <div class="card bg-bento-dark" style="padding:32px 42px 24px; justify-content:space-between;">
        <div class="grain"></div>
        <div class="glass-panel" style="flex:1;padding:30px 34px;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;">
            <div>
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="dot mint"></span>
                <span class="mono" style="font-size:13px;color:var(--muted);letter-spacing:0.12em;">SPOT GOLD · ${esc(card.symbol)}</span>
                ${sampleTag(brand)}
              </div>
              <div style="display:flex;align-items:baseline;gap:16px;margin-top:8px;">
                <span class="sora tnum" style="font-size:74px;font-weight:700;letter-spacing:-0.035em;">$${fmtPrice(card.price)}</span>
                <span class="pill mint" style="font-size:14px;">${chgStr}</span>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:12px;">
              <div style="display:flex;gap:6px;background:rgba(255,255,255,0.05);padding:5px;border-radius:12px;border:1px solid var(--border-soft);">
                ${(card.timeframes || ["15M","1H","4H","1D"]).map(tf => `
                  <span class="mono" style="padding:7px 14px;border-radius:8px;font-size:12px;font-weight:700;${tf === card.activeTf ? "background:#34F5A4;color:#05140E;" : "color:var(--muted);"}">${tf}</span>
                `).join("")}
              </div>
              <div class="mono" style="font-size:12px;color:var(--muted);">SPREAD ${esc(card.spread || "0.18")} · ${esc(card.session)}</div>
            </div>
          </div>

          <div style="margin:6px -10px;">
            ${svgNeonCurve({
              series: closes, width: 1130, height: 295,
              color: "#34F5A4", coreColor: "#E6FFF4", strokeWidth: 3.8, fillTop: 0.30,
              pad: { top: 44, right: 24, bottom: 16, left: 24 },
              orbIndex: closes.length - 1, orbRadius: 11,
              tooltips: (card.annotations || []).map(a => ({ index: a.index, label: a.label, color: "#34F5A4", above: true })),
              idSuffix: "lpC"
            })}
          </div>

          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;border-top:1px solid var(--border-soft);padding-top:14px;">
            <div><div class="mono" style="font-size:11px;color:var(--muted);">24H HIGH</div><div class="mono" style="font-size:18px;font-weight:700;margin-top:2px;">$${fmtPrice(card.high)}</div></div>
            <div><div class="mono" style="font-size:11px;color:var(--muted);">24H LOW</div><div class="mono" style="font-size:18px;font-weight:700;margin-top:2px;">$${fmtPrice(card.low)}</div></div>
            <div><div class="mono" style="font-size:11px;color:var(--muted);">PREV CLOSE</div><div class="mono" style="font-size:18px;font-weight:700;margin-top:2px;">$${fmtPrice(card.previousClose)}</div></div>
            <div><div class="mono" style="font-size:11px;color:var(--muted);">UPDATED</div><div class="mono" style="font-size:15px;font-weight:600;margin-top:4px;color:var(--mint);">${esc(card.timestamp)}</div></div>
          </div>
        </div>
        ${brandFooter(brand, { style: "glass", showDisclaimer: false, compact: true })}
      </div>
    `;
  }

  function renderPerformance(card, brand, variant) {
    if (variant === "A") {
      // CINEMATIC VICTORY STAGE (Bruno celebrating)
      return `
        <div class="card bg-win-stage" style="padding:34px 46px 22px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:420px;height:140px;right:40px;bottom:70px;background:rgba(240,201,107,0.28);"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill mint"><span class="dot mint"></span>${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="display:grid;grid-template-columns:1.25fr 0.75fr;gap:20px;align-items:center;flex:1;position:relative;z-index:10;">
            <div>
              <div class="sora tnum mint-text" style="font-size:116px;font-weight:700;line-height:0.92;letter-spacing:-0.04em;">${esc(card.headlineAccent)}</div>
              <div style="font-size:20px;color:rgba(255,255,255,0.78);margin-top:8px;">${esc(card.headline)} · ${esc(card.caption)}</div>
              <div style="margin:12px 0 8px -14px;">
                ${svgNeonCurve({
                  series: card.series, width: 730, height: 215,
                  color: "#34F5A4", coreColor: "#E8FFF5", strokeWidth: 4, fillTop: 0.26,
                  pad: { top: 32, right: 24, bottom: 16, left: 16 },
                  orbIndex: card.series.length - 1, orbRadius: 10,
                  tooltips: [{ index: card.series.length - 2, label: card.markerLabel || "+1,248 pips", color: "#34F5A4", above: true }],
                  idSuffix: "pfA"
                })}
              </div>
              <div style="display:flex;gap:14px;">
                ${card.stats.map(s => `
                  <div class="glass-tile" style="min-width:140px;padding:10px 16px;">
                    <div class="mono" style="font-size:11px;color:var(--muted);">${esc(s.label)}</div>
                    <div class="mono" style="font-size:22px;font-weight:700;margin-top:2px;">${esc(s.value)}</div>
                  </div>
                `).join("")}
              </div>
            </div>

            <div style="display:flex;justify-content:center;align-items:flex-end;">
              <img src="${card.art}" class="char-drop" style="height:455px;max-width:420px;" />
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    if (variant === "B") {
      // VELOVIS "70%" DIRECT EDITORIAL HOMAGE
      return `
        <div class="card bg-velovis-mint" style="padding:36px 52px 22px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="mono" style="font-size:13px;letter-spacing:0.16em;color:rgba(255,255,255,0.65);">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:15;margin-top:-10px;">
            <div style="font-size:20px;color:rgba(255,255,255,0.78);letter-spacing:0.04em;">${esc(card.headline)} <span style="color:var(--mint);">↗</span></div>
            <div class="tnum" style="font-family:'InterTight',sans-serif;font-size:154px;font-weight:300;line-height:0.94;letter-spacing:-0.045em;color:#FFFFFF;">${esc(card.headlineAccent)}</div>
          </div>

          <div style="position:relative;z-index:12;margin:-24px -52px -8px;">
            ${svgNeonCurve({
              series: card.series, width: 1280, height: 265,
              color: "#52FFBA", coreColor: "#FFFFFF", strokeWidth: 6, fillTop: 0.14,
              pad: { top: 44, right: 0, bottom: 26, left: 0 },
              orbIndex: Math.floor(card.series.length * 0.58), orbRadius: 17,
              idSuffix: "pfB"
            })}
          </div>

          <div style="display:flex;justify-content:center;gap:28px;position:relative;z-index:15;margin-bottom:6px;">
            ${card.stats.map(s => `
              <div style="text-align:center;">
                <span class="mono" style="font-size:12px;color:var(--muted);margin-right:8px;">${esc(s.label)}</span>
                <span class="mono" style="font-size:18px;font-weight:700;color:#FFFFFF;">${esc(s.value)}</span>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
        </div>
      `;
    }

    // Variant C: INSTITUTIONAL BENTO ANALYTICS
    return `
      <div class="card bg-bento-dark" style="padding:30px 40px 22px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <div style="display:flex;gap:10px;align-items:center;">
            <span class="pill mint"><span class="dot mint"></span>VERIFIED LEDGER</span>
            <span class="mono" style="font-size:13px;color:var(--muted);">${esc(card.eyebrow)}</span>
          </div>
          ${sampleTag(brand)}
        </div>

        <div style="display:grid;grid-template-columns:340px 1fr;gap:20px;flex:1;margin:14px 0;position:relative;z-index:10;">
          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="glass-panel" style="padding:26px;flex:1;display:flex;flex-direction:column;justify-content:space-between;">
              <div class="mono" style="font-size:12px;color:var(--muted);letter-spacing:0.12em;">CLOSED WIN RATE</div>
              <div class="sora tnum mint-text" style="font-size:80px;font-weight:700;line-height:1;letter-spacing:-0.04em;">${esc(card.headlineAccent)}</div>
              <div>
                <div style="height:10px;border-radius:999px;background:rgba(255,77,94,0.35);overflow:hidden;margin-bottom:8px;">
                  <div style="width:78.3%;height:100%;background:linear-gradient(90deg,#10B981,#34F5A4);"></div>
                </div>
                <div class="mono" style="font-size:12px;color:var(--muted);">18 WINS · ${card.losses || 5} LOSSES</div>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
              ${card.stats.slice(0, 2).map(s => `
                <div class="glass-panel" style="padding:16px 18px;">
                  <div class="mono" style="font-size:11px;color:var(--muted);">${esc(s.label)}</div>
                  <div class="mono" style="font-size:26px;font-weight:700;margin-top:4px;">${esc(s.value)}</div>
                </div>
              `).join("")}
            </div>
          </div>

          <div class="glass-panel" style="padding:24px 26px;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <div class="mono" style="font-size:12px;color:var(--muted);letter-spacing:0.12em;">CUMULATIVE EQUITY CURVE</div>
                <div class="sora" style="font-size:24px;font-weight:600;margin-top:4px;">${esc(card.caption)}</div>
              </div>
              <span class="pill gold">BEST ${esc(card.stats[2]?.value || "+260")}</span>
            </div>
            ${svgNeonCurve({
              series: card.series, width: 780, height: 325,
              color: "#34F5A4", coreColor: "#E8FFF5", strokeWidth: 3.8, fillTop: 0.28,
              pad: { top: 44, right: 24, bottom: 18, left: 16 },
              orbIndex: card.series.length - 1, orbRadius: 11,
              tooltips: [{ index: card.series.length - 2, label: card.markerLabel || "+1,248 pips", color: "#34F5A4", above: true }],
              idSuffix: "pfC"
            })}
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true })}
      </div>
    `;
  }

  function renderSummary(card, brand, variant) {
    if (variant === "A") {
      // DISCORD CHECKPOINT WRAPPED STAGE
      return `
        <div class="card bg-risen-gold" style="padding:44px 52px 34px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:460px;height:200px;left:50%;top:34%;transform:translateX(-50%);background:rgba(240,201,107,0.30);"></div>

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill gold">${esc(card.eyebrow)} · ${esc(card.period)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:10;">
            <div class="sora chrome-text" style="font-size:66px;font-weight:800;letter-spacing:0.02em;line-height:1;">${esc(card.title)}</div>
            <div style="margin:12px 0;display:flex;justify-content:center;">
              <img src="${card.art}" class="char-drop" style="height:415px;" />
            </div>
          </div>

          <div class="glass-panel" style="padding:24px 28px;display:grid;grid-template-columns:repeat(3,1fr);gap:20px 24px;position:relative;z-index:10;">
            ${card.stats.map((s, idx) => `
              <div>
                <div class="mono" style="font-size:11px;color:var(--muted);letter-spacing:0.1em;">${esc(s.label)}</div>
                <div class="sora tnum" style="font-size:28px;font-weight:700;margin-top:4px;color:${idx === 2 ? "var(--mint)" : idx === 1 ? "var(--gold)" : "#FFFFFF"};">${esc(s.value)}</div>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    if (variant === "B") {
      // EDITORIAL WRAPPED (Risen + Velovis)
      const curve = [120, 210, 190, 340, 480, 450, 620, 790, 880, 1020, 1140, 1248];
      return `
        <div class="card bg-velovis-mint" style="padding:48px 56px 36px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="mono" style="font-size:14px;letter-spacing:0.16em;color:rgba(255,255,255,0.7);">${esc(card.period)} RECAP</span>
            ${sampleTag(brand)}
          </div>

          <div style="position:relative;z-index:15;">
            <div class="mono" style="font-size:15px;color:var(--mint);letter-spacing:0.14em;">MONTHLY CHECKPOINT ↗</div>
            <div class="tnum" style="font-family:'InterTight',sans-serif;font-size:164px;font-weight:300;line-height:0.95;letter-spacing:-0.05em;margin-top:6px;">+1,248</div>
            <div style="font-size:26px;color:rgba(255,255,255,0.76);margin-top:8px;">Total pips closed across 23 signals · <span style="color:var(--mint);font-weight:600;">78.3% win rate</span></div>
          </div>

          <div style="margin:-10px -56px;">
            ${svgNeonCurve({
              series: curve, width: 1080, height: 220,
              color: "#34F5A4", coreColor: "#FFFFFF", strokeWidth: 5.5, fillTop: 0.16,
              pad: { top: 36, right: 0, bottom: 20, left: 0 },
              orbIndex: 8, orbRadius: 16, idSuffix: "sumB"
            })}
          </div>

          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;position:relative;z-index:15;">
            ${card.stats.slice(3).map(s => `
              <div class="glass-tile" style="padding:18px 20px;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(s.label)}</div>
                <div class="sora" style="font-size:26px;font-weight:700;margin-top:4px;">${esc(s.value)}</div>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: COLLECTIBLE BENTO RECAP
    return `
      <div class="card bg-bento-dark" style="padding:42px 46px 34px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <div>
            <div class="mono" style="font-size:12px;color:var(--gold);letter-spacing:0.14em;">${esc(card.eyebrow)}</div>
            <div class="sora" style="font-size:38px;font-weight:700;margin-top:2px;">${esc(card.period)}</div>
          </div>
          ${sampleTag(brand)}
        </div>

        <div style="display:grid;grid-template-columns:1.1fr 0.9fr;gap:18px;flex:1;margin:20px 0;position:relative;z-index:10;">
          <div style="display:flex;flex-direction:column;gap:18px;">
            <div class="glass-panel" style="padding:28px;background:linear-gradient(150deg,rgba(52,245,164,0.14),rgba(255,255,255,0.02));border-color:rgba(52,245,164,0.32);">
              <div class="mono" style="font-size:12px;color:var(--mint);">TOTAL PIPS</div>
              <div class="sora tnum mint-text" style="font-size:84px;font-weight:700;line-height:1;margin-top:8px;">${esc(card.stats[2].value)}</div>
              <div style="font-size:15px;color:var(--muted);margin-top:8px;">Across ${esc(card.stats[0].value)} closed gold signals</div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;flex:1;">
              <div class="glass-panel" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(card.stats[1].label)}</div>
                <div class="sora tnum gold-text" style="font-size:44px;font-weight:700;">${esc(card.stats[1].value)}</div>
              </div>
              <div class="glass-panel" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(card.stats[3].label)}</div>
                <div class="sora" style="font-size:38px;font-weight:700;">${esc(card.stats[3].value)}</div>
              </div>
              <div class="glass-panel" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(card.stats[4].label)}</div>
                <div class="sora" style="font-size:32px;font-weight:700;color:var(--mint);">${esc(card.stats[4].value)}</div>
              </div>
              <div class="glass-panel" style="padding:22px;display:flex;flex-direction:column;justify-content:space-between;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(card.stats[5].label)}</div>
                <div class="sora" style="font-size:32px;font-weight:700;">${esc(card.stats[5].value)}</div>
              </div>
            </div>
          </div>

          <div class="glass-panel" style="padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;background:radial-gradient(circle at 50% 45%, rgba(240,201,107,0.16), rgba(255,255,255,0.02) 70%);">
            <span class="pill gold">${esc(card.name)}</span>
            <img src="${card.art}" class="char-drop" style="height:490px;max-width:100%;" />
            <div class="mono" style="font-size:12px;color:var(--muted);letter-spacing:0.12em;">${esc(card.level)} · ${esc(card.edition)}</div>
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }

  function renderVip(card, brand, variant) {
    if (variant === "A") {
      // LUXURY BLACK-CARD MASCOT STAGE
      return `
        <div class="card bg-risen-gold" style="padding:44px 52px 34px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:460px;height:220px;left:50%;top:34%;transform:translateX(-50%);background:rgba(240,201,107,0.34);"></div>

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill gold">${esc(card.eyebrow)} · ${esc(card.tier)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:10;">
            <div class="sora" style="font-size:64px;font-weight:700;letter-spacing:-0.02em;">${esc(card.headline)} <span class="gold-text">${esc(card.headlineAccent)}</span></div>
            <div style="margin:8px 0;display:flex;justify-content:center;">
              <img src="${card.art}" class="char-drop" style="height:430px;" />
            </div>
            <div class="sora chrome-text" style="font-size:58px;font-weight:800;letter-spacing:0.06em;">${esc(card.name)}</div>
            <div class="mono" style="font-size:13px;color:var(--gold);letter-spacing:0.16em;margin-top:4px;">${esc(card.memberCode)} · ${esc(card.since)}</div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;position:relative;z-index:10;">
            ${card.perks.map(p => `
              <div class="glass-tile" style="text-align:center;border-color:rgba(240,201,107,0.28);">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(p.label)}</div>
                <div class="sora" style="font-size:26px;font-weight:700;margin-top:4px;color:var(--gold);">${esc(p.value)}</div>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    if (variant === "B") {
      // OBSIDIAN METAL CENTURION PASS (Editorial)
      return `
        <div class="card bg-risen-gold" style="padding:48px 54px 36px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="mono" style="font-size:13px;letter-spacing:0.18em;color:var(--gold);">TELES FX PRIVATE DESK</span>
            ${sampleTag(brand)}
          </div>

          <div style="position:relative;z-index:12;flex:1;display:flex;align-items:center;justify-content:center;">
            <div style="width:100%;height:590px;border-radius:34px;padding:44px 48px;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;
                        background:linear-gradient(135deg,#18140E 0%,#0A0908 48%,#1E170C 100%);
                        border:1.5px solid rgba(240,201,107,0.52);
                        box-shadow:0 36px 80px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,243,204,0.45);">
              <div style="position:absolute;right:-30px;top:-40px;font-family:'Sora';font-size:260px;font-weight:800;color:rgba(240,201,107,0.055);letter-spacing:-0.05em;pointer-events:none;">VIP</div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div class="brand-mark" style="font-size:20px;"><span class="logo-sq" style="width:28px;height:28px;font-size:16px;">T</span>TELES <span class="fx">FX</span></div>
                <span class="pill gold">${esc(card.tier)}</span>
              </div>

              <div>
                <div class="mono" style="font-size:13px;color:var(--gold);letter-spacing:0.2em;">MEMBER PASS</div>
                <div class="sora gold-text" style="font-size:84px;font-weight:800;letter-spacing:0.04em;line-height:1;margin-top:8px;">${esc(card.name)}</div>
                <div class="mono" style="font-size:16px;color:rgba(255,255,255,0.62);letter-spacing:0.18em;margin-top:12px;">${esc(card.memberCode)}</div>
              </div>

              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:18px;border-top:1px solid rgba(240,201,107,0.22);padding-top:22px;">
                ${card.perks.map(p => `
                  <div>
                    <div class="mono" style="font-size:11px;color:var(--muted);">${esc(p.label)}</div>
                    <div class="sora" style="font-size:26px;font-weight:700;margin-top:4px;">${esc(p.value)}</div>
                  </div>
                `).join("")}
              </div>
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: GLASS COLLECTIBLE PASS (Kairo the VIP Whale)
    return `
      <div class="card bg-blue-leader" style="padding:44px 50px 34px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <span class="pill blue">WHALE DESK · VIP ACCESS</span>
          ${sampleTag(brand)}
        </div>

        <div class="glass-panel" style="flex:1;margin:22px 0;padding:34px;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;border-color:rgba(240,201,107,0.35);">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div class="mono" style="font-size:12px;color:var(--gold);letter-spacing:0.16em;">${esc(card.memberCode)}</div>
              <div class="sora" style="font-size:58px;font-weight:800;margin-top:4px;">${esc(card.name)}</div>
            </div>
            <span class="pill gold">${esc(card.plan)}</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:center;flex:1;position:relative;">
            <div class="floor-glow" style="width:360px;height:200px;background:rgba(59,130,246,0.35);"></div>
            <img src="${card.altArt || card.art}" class="char-drop" style="height:410px;position:relative;z-index:2;" />
          </div>

          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;">
            ${card.perks.map(p => `
              <div class="glass-tile" style="text-align:center;">
                <div class="mono" style="font-size:11px;color:var(--muted);">${esc(p.label)}</div>
                <div class="sora" style="font-size:24px;font-weight:700;color:var(--gold);margin-top:4px;">${esc(p.value)}</div>
              </div>
            `).join("")}
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }

  function renderProfile(card, brand, variant) {
    if (variant === "A") {
      // DUOLINGO-STYLE COLLECTIBLE MINT CARD
      return `
        <div class="card bg-mint-collectible" style="padding:36px 40px 28px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="collect-inner" style="flex:1;padding:34px 36px;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;margin-bottom:16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="background:#0B261C;color:#6EF9BE;padding:8px 16px;border-radius:999px;font-family:'GeistMono';font-size:13px;font-weight:700;letter-spacing:0.08em;">${esc(card.eyebrow)} · LVL ${card.level}</span>
              ${brand.sample ? `<span style="font-family:'GeistMono';font-size:12px;color:#0B261C;opacity:0.65;font-weight:700;">${esc(brand.sampleLabel || "SAMPLE DATA")}</span>` : ""}
            </div>

            <div style="display:flex;justify-content:center;align-items:center;position:relative;margin:4px 0;">
              <img src="${card.art}" style="height:415px;object-fit:contain;filter:drop-shadow(0 22px 24px rgba(8,40,28,0.28));" />
              <div style="position:absolute;right:8px;bottom:14px;background:#0D9459;color:#FFFFFF;padding:12px 26px;border-radius:18px;font-family:'Sora';font-size:28px;font-weight:800;letter-spacing:0.04em;box-shadow:0 12px 24px rgba(13,148,89,0.35);">
                ${esc(card.name.split(" ")[0])}
              </div>
            </div>

            <div style="background:#F3FAF6;border:1.5px solid rgba(11,38,28,0.10);border-radius:22px;padding:18px 24px;display:flex;flex-direction:column;gap:12px;">
              ${card.rows.map(r => `
                <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(11,38,28,0.07);padding-bottom:8px;">
                  <span class="mono" style="font-size:13px;color:#3C5C4E;font-weight:600;">${esc(r.label)}</span>
                  <span class="sora" style="font-size:20px;font-weight:700;color:#091310;">${esc(r.value)}</span>
                </div>
              `).join("")}
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    if (variant === "B") {
      // DARK EDITORIAL TRADER DOSSIER (Risen mood)
      return `
        <div class="card bg-risen-gold" style="padding:48px 54px 36px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill gold">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="position:relative;z-index:12;">
            <div class="mono" style="font-size:15px;color:var(--gold);letter-spacing:0.14em;">${esc(card.handle)} · ${esc(card.rank)}</div>
            <div class="sora chrome-text" style="font-size:84px;font-weight:700;line-height:0.96;letter-spacing:-0.03em;margin-top:8px;">${esc(card.name)}</div>
            <div style="margin-top:18px;display:flex;gap:12px;">
              <span class="pill mint">LEVEL ${card.level}</span>
              <span class="pill">XP ${card.xpPct}%</span>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:0;position:relative;z-index:12;border-top:1px solid rgba(255,255,255,0.14);">
            ${card.rows.map(r => `
              <div style="display:flex;justify-content:space-between;align-items:baseline;padding:24px 4px;border-bottom:1px solid rgba(255,255,255,0.10);">
                <span class="mono" style="font-size:14px;color:var(--muted);letter-spacing:0.12em;">${esc(r.label)}</span>
                <span class="sora" style="font-size:34px;font-weight:600;">${esc(r.value)}</span>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: FINTECH GLASS ID CARD
    return `
      <div class="card bg-bento-dark" style="padding:44px 48px 34px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <span class="pill mint"><span class="dot mint"></span>ACTIVE TRADER ID</span>
          ${sampleTag(brand)}
        </div>

        <div class="glass-panel" style="padding:34px;flex:1;margin:20px 0;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;">
          <div style="display:flex;align-items:center;gap:28px;">
            <div style="width:180px;height:180px;border-radius:30px;background:radial-gradient(circle at 50% 40%, rgba(52,245,164,0.22), rgba(255,255,255,0.03));border:1.5px solid rgba(52,245,164,0.45);display:flex;align-items:center;justify-content:center;padding:10px;flex-shrink:0;">
              <img src="${card.art}" class="char-drop" style="height:164px;" />
            </div>
            <div style="flex:1;">
              <div class="mono" style="font-size:13px;color:var(--gold);letter-spacing:0.14em;">${esc(card.rank)}</div>
              <div class="sora" style="font-size:48px;font-weight:700;line-height:1.05;margin-top:4px;">${esc(card.name)}</div>
              <div class="mono" style="font-size:14px;color:var(--muted);margin-top:6px;">${esc(card.handle)} · LEVEL ${card.level}</div>
              <div style="margin-top:16px;">
                <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;">
                  <span class="mono" style="color:var(--muted);">SEASON XP PROGRESS</span>
                  <span class="mono" style="color:var(--mint);">${card.xpPct}%</span>
                </div>
                <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
                  <div style="width:${card.xpPct}%;height:100%;background:linear-gradient(90deg,#10B981,#34F5A4);"></div>
                </div>
              </div>
            </div>
          </div>

          <div class="glass-tile" style="margin-top:22px;padding:18px 24px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div class="mono" style="font-size:11px;color:var(--muted);letter-spacing:0.12em;">RECENT SIGNAL STREAK</div>
              <div style="font-size:15px;color:rgba(255,255,255,0.82);margin-top:4px;">6 consecutive closed TP hits</div>
            </div>
            <div style="display:flex;gap:8px;">
              ${["W","W","W","W","W","W"].map(w => `<span class="mono" style="width:36px;height:36px;border-radius:10px;background:rgba(52,245,164,0.16);border:1px solid rgba(52,245,164,0.45);color:var(--mint);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;">${w}</span>`).join("")}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:18px;">
            ${card.rows.map((r, i) => `
              <div class="glass-tile" style="padding:24px 26px;">
                <div class="mono" style="font-size:12px;color:var(--muted);letter-spacing:0.1em;">${esc(r.label)}</div>
                <div class="sora" style="font-size:34px;font-weight:700;margin-top:8px;color:${i === 3 ? "var(--mint)" : "#FFFFFF"};">${esc(r.value)}</div>
              </div>
            `).join("")}
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }

  function renderMilestone(card, brand, variant) {
    if (variant === "A") {
      // CINEMATIC CELEBRATION STAGE (Bruno cheering, NO weird blue orb!)
      return `
        <div class="card bg-risen-gold" style="padding:44px 52px 34px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:520px;height:220px;left:50%;bottom:120px;transform:translateX(-50%);background:rgba(240,201,107,0.38);"></div>

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill gold">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:12;">
            <div class="sora tnum gold-text" style="font-size:158px;font-weight:800;line-height:0.95;letter-spacing:-0.04em;">${esc(card.value)}</div>
            <div class="sora" style="font-size:28px;font-weight:600;margin-top:10px;">${esc(card.caption)}</div>
            <div style="margin-top:12px;"><span class="pill">${esc(card.sub)}</span></div>
          </div>

          <div style="display:flex;justify-content:center;align-items:flex-end;position:relative;z-index:12;margin:-10px 0;">
            <img src="${card.art}" class="char-drop" style="height:415px;" />
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    if (variant === "B") {
      // CHROME MONUMENT EDITORIAL (Chrome $175,720 ref + Velovis curve)
      const curve = [100, 240, 310, 480, 620, 740, 910, 1080, 1248];
      return `
        <div class="card bg-velovis-mint" style="padding:48px 56px 36px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill mint">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:15;margin-top:24px;">
            <div class="mono" style="font-size:14px;color:var(--mint);letter-spacing:0.18em;text-transform:uppercase;">MILESTONE UNLOCKED ↗</div>
            <div class="tnum chrome-text" style="font-family:'InterTight',sans-serif;font-size:190px;font-weight:600;line-height:0.92;letter-spacing:-0.055em;margin-top:10px;">${esc(card.value)}</div>
            <div style="font-size:28px;color:rgba(255,255,255,0.82);margin-top:18px;">${esc(card.caption)}</div>
            <div class="mono" style="font-size:14px;color:var(--muted);margin-top:8px;">${esc(card.sub)}</div>
          </div>

          <div style="margin:0 -56px;">
            ${svgNeonCurve({
              series: curve, width: 1080, height: 260,
              color: "#52FFBA", coreColor: "#FFFFFF", strokeWidth: 6, fillTop: 0.16,
              pad: { top: 44, right: 0, bottom: 24, left: 0 },
              orbIndex: 5, orbRadius: 18, idSuffix: "msB"
            })}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: STEPPED-BAR MILESTONE BENTO (25% / 10% referral ref style)
    const items = (card.weeklyBreakdown || []).map((w, i) => ({
      value: w.pips,
      bigText: `+${w.pips}`,
      subText: w.label + " pips",
      color: i === 3 ? "#34F5A4" : i === 1 ? "#F0C96B" : "#DCE2EC"
    }));
    return `
      <div class="card bg-bento-dark" style="padding:46px 50px 36px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <span class="pill mint">${esc(card.eyebrow)}</span>
          ${sampleTag(brand)}
        </div>

        <div style="position:relative;z-index:12;">
          <div class="sora tnum mint-text" style="font-size:118px;font-weight:800;line-height:0.95;letter-spacing:-0.04em;">${esc(card.value)}</div>
          <div style="font-size:24px;color:rgba(255,255,255,0.8);margin-top:8px;">${esc(card.caption)} · <span class="mono" style="font-size:16px;color:var(--muted);">${esc(card.sub)}</span></div>
        </div>

        <div class="glass-panel" style="padding:24px 16px 12px;position:relative;z-index:12;">
          ${svgSteppedBars({ items, width: 940, height: 470 })}
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }

  function renderCharacter(card, brand, variant) {
    if (variant === "A") {
      // DESIGNER-TOY COLLECTOR POSTER (4:5)
      return `
        <div class="card bg-risen-gold" style="padding:48px 54px 36px; justify-content:space-between;">
          <div class="grain"></div>
          <div class="floor-glow" style="width:520px;height:280px;left:50%;top:42%;transform:translateX(-50%);background:rgba(240,201,107,0.34);"></div>

          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill gold">${esc(card.eyebrow)} · ${esc(card.serial)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:12;">
            <div class="sora gold-text" style="font-size:96px;font-weight:800;letter-spacing:0.04em;line-height:0.95;">${esc(card.name)}</div>
            <div class="mono" style="font-size:16px;color:rgba(255,255,255,0.68);letter-spacing:0.16em;margin-top:8px;">${esc(card.role)}</div>
          </div>

          <div style="display:flex;justify-content:center;align-items:center;position:relative;z-index:12;flex:1;">
            <img src="${card.art}" class="char-drop" style="height:660px;max-width:860px;" />
          </div>

          <div style="position:relative;z-index:12;">
            <div style="text-align:center;font-size:24px;color:rgba(255,255,255,0.88);margin-bottom:18px;font-weight:500;">"${esc(card.quote)}"</div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:18px;">
              ${card.traits.map(t => `
                <div class="glass-tile" style="text-align:center;padding:16px;">
                  <div class="mono" style="font-size:11px;color:var(--muted);">${esc(t.label)}</div>
                  <div class="sora" style="font-size:22px;font-weight:700;color:var(--gold);margin-top:4px;">${esc(t.value)}</div>
                </div>
              `).join("")}
            </div>
            ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
          </div>
        </div>
      `;
    }

    if (variant === "B") {
      // HOLOGRAPHIC TRADING CARD (Editorial 4:5)
      return `
        <div class="card bg-obsidian-grid" style="padding:44px 48px 34px; justify-content:space-between;">
          <div class="grain"></div>
          ${litCells("gold")}
          <div style="position:absolute;top:150px;left:0;right:0;text-align:center;font-family:'Sora';font-size:210px;font-weight:800;color:rgba(240,201,107,0.06);letter-spacing:0.04em;pointer-events:none;">${esc(card.name)}</div>

          <div style="flex:1;border:1.5px solid rgba(240,201,107,0.45);border-radius:30px;padding:34px 36px;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;background:linear-gradient(180deg,rgba(255,255,255,0.04),rgba(240,201,107,0.06));margin-bottom:16px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span class="mono" style="font-size:14px;color:var(--gold);letter-spacing:0.16em;">${esc(card.serial)}</span>
              ${sampleTag(brand)}
            </div>

            <div style="display:flex;justify-content:center;align-items:center;flex:1;">
              <img src="characters_v4/aurel_vip.png" class="char-drop" style="height:640px;" />
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid rgba(255,255,255,0.12);padding-bottom:16px;margin-bottom:16px;">
                <div>
                  <div class="sora" style="font-size:52px;font-weight:800;">${esc(card.name)}</div>
                  <div style="font-size:18px;color:var(--muted);">${esc(card.quote)}</div>
                </div>
                <span class="pill gold">${esc(card.role)}</span>
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;">
                ${card.traits.map(t => `
                  <div>
                    <div class="mono" style="font-size:11px;color:var(--muted);">${esc(t.label)}</div>
                    <div class="sora" style="font-size:24px;font-weight:700;margin-top:4px;">${esc(t.value)}</div>
                  </div>
                `).join("")}
              </div>
            </div>
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: VIBRANT DUOLINGO COLLECTIBLE CARD (4:5)
    return `
      <div class="card bg-mint-collectible" style="padding:36px 40px 28px; justify-content:space-between;">
        <div class="grain"></div>
        <div class="collect-inner" style="flex:1;padding:36px 38px;display:flex;flex-direction:column;justify-content:space-between;position:relative;z-index:10;margin-bottom:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="background:#0B261C;color:#F0C96B;padding:8px 16px;border-radius:999px;font-family:'GeistMono';font-size:13px;font-weight:700;">${esc(card.serial)}</span>
            <span style="background:#0D9459;color:#FFFFFF;padding:8px 16px;border-radius:999px;font-family:'GeistMono';font-size:13px;font-weight:700;">MAIN HERO</span>
          </div>

          <div style="text-align:center;margin-top:8px;">
            <div class="sora" style="font-size:66px;font-weight:800;color:#091310;line-height:0.95;">${esc(card.name)}</div>
            <div style="font-size:19px;color:#2E5244;font-weight:600;margin-top:6px;">${esc(card.quote)}</div>
          </div>

          <div style="display:flex;justify-content:center;align-items:center;flex:1;">
            <img src="${card.art}" style="height:560px;object-fit:contain;filter:drop-shadow(0 24px 28px rgba(8,40,28,0.28));" />
          </div>

          <div style="background:#F3FAF6;border:1.5px solid rgba(11,38,28,0.10);border-radius:24px;padding:22px 26px;display:flex;flex-direction:column;gap:14px;">
            ${(card.meters || []).map(m => `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:700;color:#091310;margin-bottom:5px;">
                  <span class="mono">${esc(m.label)}</span>
                  <span class="mono" style="color:#0D9459;">${m.value}%</span>
                </div>
                <div style="height:10px;border-radius:999px;background:rgba(11,38,28,0.10);overflow:hidden;">
                  <div style="width:${m.value}%;height:100%;background:linear-gradient(90deg,#0D9459,#34F5A4);border-radius:999px;"></div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }

  function renderLeaderboard(card, brand, variant) {
    if (variant === "A") {
      // ELECTRIC BLUE GLOW + MASCOT AVATARS (Direct Leaderboard ref, zero dead gap!)
      return `
        <div class="card bg-blue-leader" style="padding:44px 48px 34px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill blue">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="text-align:center;position:relative;z-index:10;margin:4px 0 8px;">
            <div class="sora chrome-text" style="font-size:74px;font-weight:800;letter-spacing:0.03em;line-height:1;">${esc(card.title)}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:16px;position:relative;z-index:10;">
            ${card.members.map((m, idx) => {
              const first = idx === 0;
              return `
                <div style="display:flex;align-items:center;justify-content:space-between;padding:${first ? "22px 28px" : "18px 26px"};border-radius:22px;
                            background:${first ? "linear-gradient(90deg, #2563EB 0%, #3B82F6 55%, #60A5FA 100%)" : "rgba(255,255,255,0.045)"};
                            border:1px solid ${first ? "rgba(191,219,254,0.65)" : "rgba(255,255,255,0.09)"};
                            box-shadow:${first ? "0 18px 44px rgba(37,99,235,0.48)" : "none"};">
                  <div style="display:flex;align-items:center;gap:20px;">
                    <span class="sora tnum" style="font-size:28px;font-weight:800;width:34px;color:${first ? "#FFFFFF" : "rgba(255,255,255,0.52)"};">${idx + 1}</span>
                    <div style="width:66px;height:66px;border-radius:50%;background:rgba(5,8,14,0.55);border:2px solid ${first ? "#FFFFFF" : "rgba(255,255,255,0.16)"};display:flex;align-items:center;justify-content:center;overflow:hidden;">
                      <img src="${m.avatar}" style="height:60px;object-fit:contain;" />
                    </div>
                    <div>
                      <div class="sora" style="font-size:26px;font-weight:700;color:#FFFFFF;">${esc(m.name)}</div>
                      <div class="mono" style="font-size:12px;color:${first ? "rgba(255,255,255,0.85)" : "var(--muted)"};margin-top:2px;">${esc(card.levelLabel)} ${m.level}</div>
                    </div>
                  </div>
                  <div class="sora tnum" style="font-size:36px;font-weight:800;color:${first ? "#FFFFFF" : "#60A5FA"};">+${m.referrals}</div>
                </div>
              `;
            }).join("")}
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;position:relative;z-index:10;margin-top:8px;">
            ${card.tiers.map((t, i) => `
              <div class="glass-panel" style="padding:20px 24px;display:flex;justify-content:space-between;align-items:center;border-color:${i === 0 ? "rgba(52,245,164,0.38)" : "rgba(255,255,255,0.12)"};">
                <div>
                  <div class="mono" style="font-size:11px;color:var(--muted);letter-spacing:0.12em;">${esc(t.label)} REWARD</div>
                  <div style="font-size:14px;color:rgba(255,255,255,0.72);margin-top:4px;">of referral deposits</div>
                </div>
                <div class="sora tnum" style="font-size:44px;font-weight:800;color:${i === 0 ? "var(--mint)" : "#FFFFFF"};">${t.value}%</div>
              </div>
            `).join("")}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    if (variant === "B") {
      // REFERRAL-TIERS EDITORIAL (Direct 25% / 10% stepped-bars ref!)
      const barItems = [
        { value: card.tiers[1].value, bigText: `${card.tiers[1].value}%`, subText: "second-level referrals", color: "#DCE2EC" },
        { value: card.tiers[0].value, bigText: `${card.tiers[0].value}%`, subText: "direct referrals", color: "#4ADE80" }
      ];
      return `
        <div class="card bg-bento-dark" style="padding:44px 48px 34px; justify-content:space-between;">
          <div class="grain"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
            <span class="pill mint">${esc(card.eyebrow)}</span>
            ${sampleTag(brand)}
          </div>

          <div style="position:relative;z-index:10;">
            <div class="sora" style="font-size:56px;font-weight:800;letter-spacing:-0.02em;">TOP <span class="mint-text">PARTNERS</span></div>
            <div style="display:flex;flex-direction:column;gap:10px;margin-top:16px;">
              ${card.members.map((m, idx) => `
                <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-radius:16px;background:rgba(255,255,255,0.035);border:1px solid ${idx === 0 ? "rgba(52,245,164,0.4)" : "rgba(255,255,255,0.08)"};">
                  <div style="display:flex;align-items:center;gap:16px;">
                    <span class="mono" style="font-size:18px;font-weight:700;color:${idx === 0 ? "var(--mint)" : "var(--muted)"};width:28px;">#${idx + 1}</span>
                    <span class="sora" style="font-size:22px;font-weight:600;">${esc(m.name)}</span>
                    <span class="mono" style="font-size:12px;color:var(--muted);">LVL ${m.level}</span>
                  </div>
                  <span class="mono" style="font-size:24px;font-weight:700;color:${idx === 0 ? "var(--mint)" : "#FFFFFF"};">+${m.referrals}</span>
                </div>
              `).join("")}
            </div>
          </div>

          <div class="glass-panel" style="padding:20px 18px 8px;position:relative;z-index:10;">
            ${svgSteppedBars({ items: barItems, width: 940, height: 390 })}
          </div>

          ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
        </div>
      `;
    }

    // Variant C: PODIUM & GLASS BENTO LEADERBOARD
    const [m1, m2, m3, m4, m5] = card.members;
    const podiumCard = (m, rank, h, glow) => `
      <div class="glass-panel" style="padding:20px 16px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;
                  border-color:${glow ? "rgba(240,201,107,0.55)" : "rgba(255,255,255,0.12)"};
                  background:${glow ? "linear-gradient(180deg,rgba(240,201,107,0.16),rgba(255,255,255,0.02))" : "rgba(255,255,255,0.035)"};">
        <span class="pill ${glow ? "gold" : ""}" style="font-size:12px;padding:5px 12px;">#${rank}</span>
        <img src="${m.avatar}" class="char-drop" style="height:${glow ? 190 : 145}px;" />
        <div>
          <div class="sora" style="font-size:${glow ? 24 : 20}px;font-weight:700;">${esc(m.name.split(" ")[0])}</div>
          <div class="sora tnum" style="font-size:${glow ? 36 : 28}px;font-weight:800;color:${glow ? "var(--gold)" : "var(--mint)"};margin-top:4px;">+${m.referrals}</div>
        </div>
      </div>
    `;
    return `
      <div class="card bg-risen-gold" style="padding:44px 48px 34px; justify-content:space-between;">
        <div class="grain"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">
          <span class="pill gold">${esc(card.eyebrow)}</span>
          ${sampleTag(brand)}
        </div>

        <div style="text-align:center;position:relative;z-index:10;">
          <div class="sora gold-text" style="font-size:66px;font-weight:800;letter-spacing:0.02em;">${esc(card.title)}</div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:16px;align-items:flex-end;position:relative;z-index:10;">
          ${podiumCard(m2, 2, 330, false)}
          ${podiumCard(m1, 1, 395, true)}
          ${podiumCard(m3, 3, 310, false)}
        </div>

        <div style="display:flex;flex-direction:column;gap:12px;position:relative;z-index:10;">
          ${[m4, m5].map((m, i) => `
            <div class="glass-panel" style="padding:16px 24px;display:flex;justify-content:space-between;align-items:center;">
              <div style="display:flex;align-items:center;gap:16px;">
                <span class="sora" style="font-size:22px;font-weight:700;color:var(--muted);">#${i + 4}</span>
                <img src="${m.avatar}" style="height:46px;object-fit:contain;" />
                <div>
                  <div class="sora" style="font-size:22px;font-weight:700;">${esc(m.name)}</div>
                  <div class="mono" style="font-size:12px;color:var(--muted);">LEVEL ${m.level}</div>
                </div>
              </div>
              <div class="sora tnum" style="font-size:28px;font-weight:700;">+${m.referrals}</div>
            </div>
          `).join("")}
        </div>

        <div class="glass-tile" style="display:flex;justify-content:space-around;align-items:center;padding:18px;position:relative;z-index:10;">
          <div><span class="mono" style="font-size:12px;color:var(--muted);margin-right:10px;">DIRECT TIER</span><span class="sora" style="font-size:28px;font-weight:800;color:var(--mint);">${card.tiers[0].value}%</span></div>
          <div style="width:1px;height:30px;background:var(--border);"></div>
          <div><span class="mono" style="font-size:12px;color:var(--muted);margin-right:10px;">2ND LEVEL</span><span class="sora" style="font-size:28px;font-weight:800;color:var(--gold);">${card.tiers[1].value}%</span></div>
        </div>

        ${brandFooter(brand, { style: "glass", showDisclaimer: false })}
      </div>
    `;
  }


  // ===== v5 NEW SIGNAL redesign =====
  function hexA(hex, a) {
    const h = String(hex || "#ffffff").replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map(x => x + x).join("") : h, 16);
    return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + a + ")";
  }

  function signalMetrics(card) {
    const buy = String(card.side).toUpperCase() !== "SELL";
    const pip = card.pipSize || 0.1;
    const ref = (card.entryLow + card.entryHigh) / 2;
    const pips = (lvl) => Math.round(Math.abs(lvl - ref) / pip);
    const risk = Math.abs(ref - card.stopLoss);
    const tps = card.targets.map((t, i) => ({ i: i + 1, price: t, pips: pips(t) }));
    const rr = risk ? Math.abs(card.targets[card.targets.length - 1] - ref) / risk : 0;
    return { buy, ref, riskPips: pips(card.stopLoss), tps, rr: rr.toFixed(1), last: card.candles[card.candles.length - 1].c };
  }

  // Real-looking candlestick chart with entry zone, TP/SL bands and right-side price tags.
  function svgTradeChart(card, o) {
    const C = o.colors, L = card.labels;
    const W = o.width, H = o.height;
    const pad = Object.assign({ top: 26, right: 150, bottom: 22, left: 18 }, o.pad || {});
    const candles = card.candles;
    const fs = o.fontSize || 15;
    const vals = [];
    candles.forEach(c => { vals.push(c.h, c.l); });
    vals.push(card.entryLow, card.entryHigh, card.stopLoss);
    const buySide = String(card.side).toUpperCase() !== 'SELL';
    const nearTp = buySide ? Math.min(...card.targets) : Math.max(...card.targets);
    vals.push(nearTp);
    let min = Math.min(...vals), max = Math.max(...vals);
    const span = max - min || 1;
    min -= span * (o.padFrac ?? 0.06); max += span * (o.padFrac ?? 0.10);
    const plotW = W - pad.left - pad.right, plotH = H - pad.top - pad.bottom;
    const yAt = v => pad.top + (1 - (v - min) / (max - min)) * plotH;
    const step = plotW / candles.length;
    const bw = Math.max(4, Math.min(o.maxBody || 16, step * 0.62));
    const x0 = pad.left, x1 = pad.left + plotW;
    const id = o.idSuffix || "tc";

    // grid + axis prices
    let grid = "";
    const ticks = o.ticks || 5;
    for (let i = 0; i <= ticks; i++) {
      const v = min + (max - min) * (i / ticks);
      const y = yAt(v);
      grid += '<line x1="' + x0 + '" y1="' + y.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(255,255,255,0.055)" stroke-width="1"/>';
      if (o.axisPrices === true) grid += '<text x="' + (x1 + 12) + '" y="' + (y + 4).toFixed(1) + '" fill="rgba(255,255,255,0.26)" font-family="GeistMono" font-size="' + (fs - 3) + '">' + fmtPrice(v) + '</text>';
    }
    for (let i = 0; i <= 6; i++) {
      const x = x0 + (plotW / 6) * i;
      grid += '<line x1="' + x.toFixed(1) + '" y1="' + pad.top + '" x2="' + x.toFixed(1) + '" y2="' + (pad.top + plotH).toFixed(1) + '" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>';
    }

    const buy = String(card.side).toUpperCase() !== "SELL";
    const yEH = yAt(card.entryHigh), yEL = yAt(card.entryLow);
    const tpFar = buy ? Math.max(...card.targets) : Math.min(...card.targets);
    const yTP = Math.max(pad.top, Math.min(pad.top + plotH, yAt(tpFar))), ySL = yAt(card.stopLoss);
    const rewardTop = Math.min(yTP, buy ? yEH : yEL), rewardBot = Math.max(yTP, buy ? yEH : yEL);
    const riskTop = Math.min(ySL, buy ? yEL : yEH), riskBot = Math.max(ySL, buy ? yEL : yEH);
    const zones =
      '<rect x="' + x0 + '" y="' + rewardTop.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + (rewardBot - rewardTop).toFixed(1) + '" fill="url(#tpz-' + id + ')"/>' +
      '<rect x="' + x0 + '" y="' + riskTop.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + (riskBot - riskTop).toFixed(1) + '" fill="url(#slz-' + id + ')"/>' +
      '<rect x="' + x0 + '" y="' + yEH.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + Math.max(3, yEL - yEH).toFixed(1) + '" fill="' + hexA(C.gold, 0.16) + '" stroke="' + hexA(C.gold, 0.55) + '" stroke-width="1"/>';

    // level lines
    const levels = [];
    card.targets.forEach((t, i) => { const above = t > max; const below = t < min; if (above || below) return;
      levels.push({ v: t, y: above ? pad.top + 2 : below ? pad.top + plotH - 2 : yAt(t), color: C.accent, text: L.tp + (i + 1) + "  " + fmtPrice(t) + (above ? " ↑" : below ? " ↓" : ""), kind: "tp", off: above || below }); });
    levels.push({ v: (card.entryHigh + card.entryLow) / 2, y: (yEH + yEL) / 2, color: C.gold, text: (o.entryTag || L.entryShort || "ENTRY"), kind: "entry" });
    levels.push({ v: card.stopLoss, y: ySL, color: C.sl, text: "SL  " + fmtPrice(card.stopLoss), kind: "sl" });
    const lines = levels.filter(lv => !lv.off).map(lv => '<line x1="' + x0 + '" y1="' + lv.y.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + lv.y.toFixed(1) + '" stroke="' + lv.color + '" stroke-width="' + (lv.kind === "entry" ? 1.2 : 1.6) + '" stroke-dasharray="' + (lv.kind === "entry" ? "2 5" : "7 5") + '" opacity="0.9"/>').join("");

    // candles
    const cs = candles.map((c, i) => {
      const cx = x0 + i * step + step / 2;
      const up = c.c >= c.o;
      const col = up ? C.up : C.down;
      const top = Math.min(yAt(c.o), yAt(c.c)), bh = Math.max(2, Math.abs(yAt(c.c) - yAt(c.o)));
      return '<line x1="' + cx.toFixed(1) + '" y1="' + yAt(c.h).toFixed(1) + '" x2="' + cx.toFixed(1) + '" y2="' + yAt(c.l).toFixed(1) + '" stroke="' + col + '" stroke-width="1.5" opacity="0.9"/>' +
        '<rect x="' + (cx - bw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="1.5" fill="' + (up ? col : col) + '" opacity="' + (up ? 0.95 : 0.92) + '"/>';
    }).join("");
    const lastC = candles[candles.length - 1];
    const lx = x0 + (candles.length - 1) * step + step / 2, ly = yAt(lastC.c);
    const lastMark = '<line x1="' + x0 + '" y1="' + ly.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + ly.toFixed(1) + '" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-dasharray="2 4"/>' +
      '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="11" fill="rgba(255,255,255,0.14)"/>' +
      '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="5" fill="#FFFFFF"/>';

    // right tags with de-collision
    const tagH = fs + 13;
    const tags = levels.map(lv => ({ ...lv, ty: lv.y })).sort((a, b) => a.ty - b.ty);
    for (let i = 1; i < tags.length; i++) if (tags[i].ty - tags[i - 1].ty < tagH + 3) tags[i].ty = tags[i - 1].ty + tagH + 3;
    for (let i = tags.length - 1; i >= 0; i--) { const lim = i === tags.length - 1 ? H - tagH / 2 - 2 : tags[i + 1].ty - tagH - 3; if (tags[i].ty > lim) tags[i].ty = lim; }
    const inlineSvg = !o.inlineLabels ? '' : levels.filter(lv => !lv.off).map(lv => '<text x="' + (x0 + 10) + '" y="' + ((lv.kind === "sl" ? lv.y + fs + 6 : lv.y - 7)).toFixed(1) + '" fill="' + lv.color + '" font-family="GeistMono" font-size="' + (fs + 1) + '" font-weight="700" letter-spacing="1">' + esc(lv.kind === "entry" ? (L.entryZone || L.entry) + " " + fmtPrice(card.entryLow) + " – " + fmtPrice(card.entryHigh) : lv.text) + '</text>').join("");
    const tagSvg = o.showTags === false ? '' : tags.map(tg => {
      const tx = x1 + 8, tw = pad.right - 14;
      const fill = tg.kind === "tp" ? C.accent : tg.kind === "sl" ? C.sl : C.gold;
      const ink = "#06100B";
      const lead = Math.abs(tg.ty - tg.y) > 1 ? '<path d="M ' + x1.toFixed(1) + ' ' + tg.y.toFixed(1) + ' L ' + (tx - 3) + ' ' + tg.ty.toFixed(1) + '" stroke="' + tg.color + '" stroke-width="1" opacity="0.7"/>' : "";
      return lead + '<rect x="' + tx + '" y="' + (tg.ty - tagH / 2).toFixed(1) + '" width="' + tw + '" height="' + tagH + '" rx="7" fill="' + fill + '"/>' +
        '<text x="' + (tx + 10) + '" y="' + (tg.ty + fs * 0.36).toFixed(1) + '" fill="' + ink + '" font-family="GeistMono" font-size="' + fs + '" font-weight="700">' + esc(tg.text) + '</text>';
    }).join("");

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block;overflow:visible;">' +
      '<defs>' +
      '<linearGradient id="tpz-' + id + '" x1="0" y1="' + (buy ? 0 : 1) + '" x2="0" y2="' + (buy ? 1 : 0) + '"><stop offset="0%" stop-color="' + C.accent + '" stop-opacity="0.20"/><stop offset="100%" stop-color="' + C.accent + '" stop-opacity="0.03"/></linearGradient>' +
      '<linearGradient id="slz-' + id + '" x1="0" y1="' + (buy ? 1 : 0) + '" x2="0" y2="' + (buy ? 0 : 1) + '"><stop offset="0%" stop-color="' + C.sl + '" stop-opacity="0.20"/><stop offset="100%" stop-color="' + C.sl + '" stop-opacity="0.03"/></linearGradient>' +
      '</defs>' + grid + zones + lines + cs + lastMark + tagSvg + inlineSvg + '</svg>';
  }

  function renderSignalNewV5(card, brand, variant) {
    const V = (card.variants && card.variants[variant]) || {};
    const C = V.colors || {};
    const L = card.labels;
    const m = signalMetrics(card);
    const sideTxt = (L.direction && L.direction[card.side]) || card.side;
    const entryTxt = fmtPrice(card.entryLow) + " – " + fmtPrice(card.entryHigh);
    const rrTxt = "1 : " + m.rr;
    const sgn = m.buy ? "+" : "−";

    if (variant === "A") {
      // CINEMATIC STAGE: big direction + level ladder on the left, real chart center, Aurel right
      return '<div class="card" style="padding:34px 44px 20px; justify-content:space-between; background: radial-gradient(760px 520px at 86% 70%, ' + hexA(C.accent, 0.20) + ', transparent 66%), radial-gradient(520px 360px at 8% 0%, ' + hexA(C.gold, 0.10) + ', transparent 65%), linear-gradient(180deg, #030504 0%, ' + C.bg + ' 60%, #05140D 100%);">' +
        '<div class="grain"></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">' +
          '<div style="display:flex;gap:10px;align-items:center;">' +
            '<span class="pill" style="background:' + hexA(C.accent, 0.14) + ';border-color:' + hexA(C.accent, 0.5) + ';color:' + C.accentSoft + ';"><span class="dot" style="background:' + C.accent + ';box-shadow:0 0 10px ' + C.accent + ';"></span>' + esc(card.eyebrow) + '</span>' +
            '<span class="mono" style="font-size:14px;color:rgba(255,255,255,0.62);letter-spacing:0.06em;">' + esc(card.signalId) + ' · ' + esc(card.session) + ' · ' + esc(card.status) + '</span>' +
          '</div>' + sampleTag(brand) +
        '</div>' +
        '<div style="display:grid;grid-template-columns:372px 1fr;gap:26px;flex:1;margin:14px 0 10px;position:relative;z-index:10;">' +
          '<div style="display:flex;flex-direction:column;justify-content:center;">' +
            '<div class="sora" style="font-size:40px;font-weight:700;letter-spacing:-0.02em;color:#fff;line-height:1;">' + esc(card.symbol) + '</div>' +
            '<div class="sora" style="font-size:112px;font-weight:800;line-height:0.92;letter-spacing:-0.05em;margin-top:4px;color:' + (m.buy ? C.accent : C.sl) + ';text-shadow:0 0 40px ' + hexA(m.buy ? C.accent : C.sl, 0.45) + ';">' + esc(sideTxt) + ' <span style="font-size:64px;vertical-align:10px;">' + (m.buy ? "↗" : "↘") + '</span></div>' +
            '<div style="margin-top:20px;border-radius:18px;overflow:hidden;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.035);">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 18px;border-left:5px solid ' + C.gold + ';background:' + hexA(C.gold, 0.08) + ';"><span class="mono" style="font-size:13px;letter-spacing:0.1em;color:' + C.gold + ';white-space:nowrap;">' + esc(L.entryShort || L.entry) + '</span><span class="mono" style="font-size:22px;font-weight:700;">' + entryTxt + '</span></div>' +
              m.tps.slice().reverse().map(tp => '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 18px;border-top:1px solid rgba(255,255,255,0.06);border-left:5px solid ' + C.accent + ';"><span class="mono" style="font-size:13px;letter-spacing:0.1em;color:' + C.accent + ';">' + esc(L.tp) + tp.i + '</span><span style="display:flex;gap:14px;align-items:baseline;"><span class="mono" style="font-size:13px;color:' + C.accentSoft + ';">' + sgn + tp.pips + '</span><span class="mono" style="font-size:22px;font-weight:700;">' + fmtPrice(tp.price) + '</span></span></div>').join("") +
              '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 18px;border-top:1px solid rgba(255,255,255,0.06);border-left:5px solid ' + C.sl + ';background:' + hexA(C.sl, 0.08) + ';"><span class="mono" style="font-size:13px;letter-spacing:0.1em;color:' + C.slSoft + ';">' + esc(L.sl) + '</span><span style="display:flex;gap:14px;align-items:baseline;"><span class="mono" style="font-size:13px;color:' + C.slSoft + ';">−' + m.riskPips + '</span><span class="mono" style="font-size:22px;font-weight:700;color:' + C.slSoft + ';">' + fmtPrice(card.stopLoss) + '</span></span></div>' +
            '</div>' +
            '<div class="mono" style="margin-top:12px;font-size:14px;color:rgba(255,255,255,0.62);letter-spacing:0.06em;">' + esc(L.rr) + ' <span style="color:#fff;font-weight:700;">' + rrTxt + '</span> · ' + esc(L.confidence) + ' <span style="color:#fff;font-weight:700;">' + card.confidence + '%</span></div>' +
          '</div>' +
          '<div style="position:relative;">' +
            '<div class="glass-panel" style="position:absolute;inset:0 150px 0 0;padding:14px 6px 8px 10px;">' +
              svgTradeChart(card, { width: 640, height: 520, colors: C, idSuffix: "snA", fontSize: 14, pad: { top: 24, right: 138, bottom: 18, left: 14 } }) +
            '</div>' +
            '<img src="' + V.art + '" class="char-drop" style="position:absolute;right:-26px;bottom:-14px;height:470px;z-index:12;" />' +
          '</div>' +
        '</div>' +
        brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true }) +
      '</div>';
    }

    if (variant === "B") {
      // EDITORIAL NEON: ForexDrift-style headline, full-width chart band, level strip, Bruno
      return '<div class="card bg-obsidian-grid" style="padding:32px 48px 20px; justify-content:space-between;">' +
        '<div class="grain"></div>' + litCells("mint") +
        '<div style="position:absolute;left:0;right:0;bottom:0;height:420px;background:radial-gradient(900px 380px at 40% 110%, ' + hexA(C.accent, 0.30) + ', transparent 70%);z-index:1;"></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;">' +
          '<div style="display:flex;align-items:center;gap:12px;"><span class="mono" style="font-size:14px;letter-spacing:0.18em;color:' + C.accent + ';">● ' + esc(card.eyebrow) + '</span><span class="mono" style="font-size:14px;letter-spacing:0.1em;color:rgba(255,255,255,0.5);">' + esc(card.signalId) + ' · ' + esc(card.session) + '</span></div>' +
          sampleTag(brand) +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-end;position:relative;z-index:10;margin-top:6px;">' +
          '<div style="display:flex;align-items:baseline;gap:26px;">' +
            '<div class="sora" style="font-size:96px;font-weight:800;letter-spacing:-0.045em;line-height:0.9;color:#fff;">' + esc(card.symbol) + '</div>' +
            '<div class="sora" style="font-size:96px;font-weight:800;letter-spacing:-0.045em;line-height:0.9;color:' + (m.buy ? C.accent : C.sl) + ';text-shadow:0 0 36px ' + hexA(m.buy ? C.accent : C.sl, 0.55) + ';">' + esc(sideTxt) + '</div>' +
          '</div>' +
          '<div style="text-align:right;padding-bottom:6px;"><div class="mono" style="font-size:13px;letter-spacing:0.14em;color:rgba(255,255,255,0.5);">' + esc(L.rr) + '</div><div class="sora" style="font-size:44px;font-weight:700;color:#fff;line-height:1;">' + rrTxt + '</div></div>' +
        '</div>' +
        '<div style="position:relative;z-index:8;margin:4px -10px 0 0;height:330px;">' +
          svgTradeChart(card, { width: 1000, height: 330, colors: C, idSuffix: "snB", fontSize: 14, pad: { top: 14, right: 215, bottom: 12, left: 6 }, showTags: false, inlineLabels: true }) +
          '<img src="' + V.art + '" class="char-drop" style="position:absolute;right:-40px;bottom:-22px;height:330px;z-index:12;" />' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:1.35fr repeat(3, 1fr) 1.1fr;gap:10px;position:relative;z-index:14;margin-bottom:10px;">' +
          '<div style="padding:12px 16px;border-radius:14px;background:rgba(8,10,10,0.78);border:1.5px solid ' + hexA(C.gold, 0.55) + ';"><div class="mono" style="font-size:12px;letter-spacing:0.12em;color:' + C.gold + ';">' + esc(L.entry) + '</div><div class="mono" style="font-size:24px;font-weight:700;margin-top:3px;">' + entryTxt + '</div></div>' +
          m.tps.map(tp => '<div style="padding:12px 16px;border-radius:14px;background:rgba(8,10,10,0.78);border:1.5px solid ' + hexA(C.accent, 0.5) + ';"><div class="mono" style="font-size:12px;letter-spacing:0.12em;color:' + C.accent + ';">' + esc(L.tp) + tp.i + ' · ' + sgn + tp.pips + '</div><div class="mono" style="font-size:24px;font-weight:700;margin-top:3px;">' + fmtPrice(tp.price) + '</div></div>').join("") +
          '<div style="padding:12px 16px;border-radius:14px;background:rgba(8,10,10,0.78);border:1.5px solid ' + hexA(C.sl, 0.6) + ';"><div class="mono" style="font-size:12px;letter-spacing:0.12em;color:' + C.slSoft + ';">' + esc(L.sl) + ' · −' + m.riskPips + '</div><div class="mono" style="font-size:24px;font-weight:700;margin-top:3px;color:' + C.slSoft + ';">' + fmtPrice(card.stopLoss) + '</div></div>' +
        '</div>' +
        brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true }) +
      '</div>';
    }

    // C: GLASS TRADE TICKET — chart panel left, ticket right
    return '<div class="card" style="padding:30px 36px 18px; justify-content:space-between; background: radial-gradient(700px 500px at 0% 0%, ' + hexA(C.accent, 0.12) + ', transparent 60%), radial-gradient(600px 420px at 100% 100%, ' + hexA(C.gold, 0.10) + ', transparent 60%), ' + C.bg + ';">' +
      '<div class="grain"></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:10;margin-bottom:14px;">' +
        '<div style="display:flex;align-items:center;gap:12px;"><span class="brand-mark"><span class="logo-sq">T</span><span>' + esc(brand.name) + ' <span class="fx">' + esc(brand.suffix) + '</span></span></span><span class="mono" style="font-size:13px;color:rgba(255,255,255,0.5);letter-spacing:0.1em;">' + esc(card.eyebrow) + ' · ' + esc(card.signalId) + '</span></div>' +
        sampleTag(brand) +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 400px;gap:18px;flex:1;position:relative;z-index:10;margin-bottom:12px;">' +
        '<div class="glass-panel" style="padding:18px 10px 10px 18px;display:flex;flex-direction:column;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding-right:12px;margin-bottom:4px;"><span class="mono" style="font-size:14px;letter-spacing:0.12em;color:rgba(255,255,255,0.7);">' + esc(L.chart) + '</span><span class="mono" style="font-size:13px;color:rgba(255,255,255,0.5);">' + esc(L.last) + ' ' + fmtPrice(m.last) + '</span></div>' +
          svgTradeChart(card, { width: 760, height: 500, colors: C, idSuffix: "snC", fontSize: 14, pad: { top: 20, right: 140, bottom: 16, left: 8 } }) +
        '</div>' +
        '<div class="glass-panel" style="padding:22px 22px 18px;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden;">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;">' +
            '<div><div class="sora" style="font-size:34px;font-weight:700;letter-spacing:-0.02em;">' + esc(card.symbol) + '</div><div class="mono" style="font-size:13px;color:rgba(255,255,255,0.55);margin-top:2px;">' + esc(card.session) + ' · ' + esc(card.status) + '</div></div>' +
            '<div class="sora" style="font-size:30px;font-weight:800;padding:8px 20px;border-radius:14px;background:' + (m.buy ? C.accent : C.sl) + ';color:#04120B;box-shadow:0 0 30px ' + hexA(m.buy ? C.accent : C.sl, 0.45) + ';">' + esc(sideTxt) + '</div>' +
          '</div>' +
          '<div style="margin-top:14px;padding:12px 16px;border-radius:14px;background:' + hexA(C.gold, 0.10) + ';border:1px solid ' + hexA(C.gold, 0.4) + ';"><div class="mono" style="font-size:12px;letter-spacing:0.12em;color:' + C.gold + ';">' + esc(L.entry) + '</div><div class="mono" style="font-size:28px;font-weight:700;margin-top:2px;">' + entryTxt + '</div></div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;margin-top:10px;">' +
            m.tps.map(tp => '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 16px;border-radius:12px;background:' + hexA(C.accent, 0.07) + ';border:1px solid ' + hexA(C.accent, 0.25) + ';"><span class="mono" style="font-size:14px;color:' + C.accent + ';font-weight:700;">' + esc(L.tp) + tp.i + '</span><span class="mono" style="font-size:13px;color:' + C.accentSoft + ';">' + sgn + tp.pips + ' ' + esc(L.pips).toLowerCase() + '</span><span class="mono" style="font-size:22px;font-weight:700;">' + fmtPrice(tp.price) + '</span></div>').join("") +
            '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 16px;border-radius:12px;background:' + hexA(C.sl, 0.09) + ';border:1px solid ' + hexA(C.sl, 0.4) + ';"><span class="mono" style="font-size:14px;color:' + C.slSoft + ';font-weight:700;">SL</span><span class="mono" style="font-size:13px;color:' + C.slSoft + ';">−' + m.riskPips + ' ' + esc(L.pips).toLowerCase() + '</span><span class="mono" style="font-size:22px;font-weight:700;color:' + C.slSoft + ';">' + fmtPrice(card.stopLoss) + '</span></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:10px;">' +
            '<div style="display:flex;gap:22px;"><div><div class="mono" style="font-size:11px;letter-spacing:0.12em;color:rgba(255,255,255,0.5);">' + esc(L.rr) + '</div><div class="sora" style="font-size:26px;font-weight:700;">' + rrTxt + '</div></div><div><div class="mono" style="font-size:11px;letter-spacing:0.12em;color:rgba(255,255,255,0.5);">' + esc(L.confidence) + '</div><div class="sora" style="font-size:26px;font-weight:700;">' + card.confidence + '%</div></div></div>' +
            '<img src="' + V.art + '" class="char-drop" style="height:150px;margin-bottom:-10px;margin-right:-4px;" />' +
          '</div>' +
        '</div>' +
      '</div>' +
      brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true }) +
    '</div>';
  }

  window.renderCard = function (data, cardId, variant = "A") {
    const card = data.cards.find((c) => c.id === cardId);
    if (!card) throw new Error("Unknown card: " + cardId);
    const brand = data.brand;
    let html = "";
    switch (card.type) {
      case "result": html = renderResult(card, brand, variant); break;
      case "signal": html = renderSignalNewV5(card, brand, variant); break;
      case "live": html = renderLivePrice(card, brand, variant); break;
      case "performance": html = renderPerformance(card, brand, variant); break;
      case "summary": html = renderSummary(card, brand, variant); break;
      case "vip": html = renderVip(card, brand, variant); break;
      case "profile": html = renderProfile(card, brand, variant); break;
      case "milestone": html = renderMilestone(card, brand, variant); break;
      case "character": html = renderCharacter(card, brand, variant); break;
      case "leaderboard": html = renderLeaderboard(card, brand, variant); break;
      default: throw new Error("Unknown type: " + card.type);
    }
    document.getElementById("root").innerHTML = html;
  };
})();
