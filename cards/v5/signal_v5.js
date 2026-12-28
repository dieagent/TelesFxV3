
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
    vals.push(card.entryLow, card.entryHigh, card.stopLoss, ...card.targets);
    let min = Math.min(...vals), max = Math.max(...vals);
    const span = max - min || 1;
    min -= span * 0.05; max += span * 0.05;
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
      if (o.axisPrices !== false) grid += '<text x="' + (x1 + 12) + '" y="' + (y + 4).toFixed(1) + '" fill="rgba(255,255,255,0.26)" font-family="GeistMono" font-size="' + (fs - 3) + '">' + fmtPrice(v) + '</text>';
    }
    for (let i = 0; i <= 6; i++) {
      const x = x0 + (plotW / 6) * i;
      grid += '<line x1="' + x.toFixed(1) + '" y1="' + pad.top + '" x2="' + x.toFixed(1) + '" y2="' + (pad.top + plotH).toFixed(1) + '" stroke="rgba(255,255,255,0.035)" stroke-width="1"/>';
    }

    const buy = String(card.side).toUpperCase() !== "SELL";
    const yEH = yAt(card.entryHigh), yEL = yAt(card.entryLow);
    const tpFar = buy ? Math.max(...card.targets) : Math.min(...card.targets);
    const yTP = yAt(tpFar), ySL = yAt(card.stopLoss);
    const rewardTop = Math.min(yTP, buy ? yEH : yEL), rewardBot = Math.max(yTP, buy ? yEH : yEL);
    const riskTop = Math.min(ySL, buy ? yEL : yEH), riskBot = Math.max(ySL, buy ? yEL : yEH);
    const zones =
      '<rect x="' + x0 + '" y="' + rewardTop.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + (rewardBot - rewardTop).toFixed(1) + '" fill="url(#tpz-' + id + ')"/>' +
      '<rect x="' + x0 + '" y="' + riskTop.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + (riskBot - riskTop).toFixed(1) + '" fill="url(#slz-' + id + ')"/>' +
      '<rect x="' + x0 + '" y="' + yEH.toFixed(1) + '" width="' + plotW.toFixed(1) + '" height="' + Math.max(3, yEL - yEH).toFixed(1) + '" fill="' + hexA(C.gold, 0.16) + '" stroke="' + hexA(C.gold, 0.55) + '" stroke-width="1"/>';

    // level lines
    const levels = [];
    card.targets.forEach((t, i) => levels.push({ v: t, y: yAt(t), color: C.accent, text: L.tp + (i + 1) + "  " + fmtPrice(t), kind: "tp" }));
    levels.push({ v: (card.entryHigh + card.entryLow) / 2, y: (yEH + yEL) / 2, color: C.gold, text: "ENTRY " + fmtPrice(card.entryLow) , kind: "entry" });
    levels.push({ v: card.stopLoss, y: ySL, color: C.sl, text: "SL  " + fmtPrice(card.stopLoss), kind: "sl" });
    const lines = levels.map(lv => '<line x1="' + x0 + '" y1="' + lv.y.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + lv.y.toFixed(1) + '" stroke="' + lv.color + '" stroke-width="' + (lv.kind === "entry" ? 1.2 : 1.6) + '" stroke-dasharray="' + (lv.kind === "entry" ? "2 5" : "7 5") + '" opacity="0.9"/>').join("");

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
    const tagSvg = tags.map(tg => {
      const tx = x1 + 8, tw = pad.right - 14;
      const fill = tg.kind === "tp" ? C.accent : tg.kind === "sl" ? C.sl : C.gold;
      const ink = "#06100B";
      const lead = Math.abs(tg.ty - tg.y) > 1 ? '<path d="M ' + x1.toFixed(1) + ' ' + tg.y.toFixed(1) + ' L ' + (tx - 3) + ' ' + tg.ty.toFixed(1) + '" stroke="' + tg.color + '" stroke-width="1" opacity="0.7"/>' : "";
      return lead + '<rect x="' + tx + '" y="' + (tg.ty - tagH / 2).toFixed(1) + '" width="' + tw + '" height="' + tagH + '" rx="7" fill="' + fill + '"/>' +
        '<text x="' + (tx + 10) + '" y="' + (tg.ty + fs * 0.36).toFixed(1) + '" fill="' + ink + '" font-family="GeistMono" font-size="' + fs + '" font-weight="700">' + esc(tg.text) + '</text>';
    }).join("");

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" style="display:block;overflow:visible;">' +
      '<defs>' +
      '<linearGradient id="tpz-' + id + '" x1="0" y1="' + (buy ? 0 : 1) + '" x2="0" y2="' + (buy ? 1 : 0) + '"><stop offset="0%" stop-color="' + C.accent + '" stop-opacity="0.20"/><stop offset="100%" stop-color="' + C.accent + '" stop-opacity="0.03"/></linearGradient>' +
      '<linearGradient id="slz-' + id + '" x1="0" y1="' + (buy ? 1 : 0) + '" x2="0" y2="' + (buy ? 0 : 1) + '"><stop offset="0%" stop-color="' + C.sl + '" stop-opacity="0.20"/><stop offset="100%" stop-color="' + C.sl + '" stop-opacity="0.03"/></linearGradient>' +
      '</defs>' + grid + zones + lines + cs + lastMark + tagSvg + '</svg>';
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
              '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 18px;border-left:5px solid ' + C.gold + ';background:' + hexA(C.gold, 0.08) + ';"><span class="mono" style="font-size:13px;letter-spacing:0.1em;color:' + C.gold + ';">' + esc(L.entry) + '</span><span class="mono" style="font-size:22px;font-weight:700;">' + entryTxt + '</span></div>' +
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
          svgTradeChart(card, { width: 1000, height: 330, colors: C, idSuffix: "snB", fontSize: 14, pad: { top: 18, right: 140, bottom: 12, left: 6 }, axisPrices: false }) +
          '<img src="' + V.art + '" class="char-drop" style="position:absolute;right:-30px;bottom:-30px;height:300px;z-index:12;" />' +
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
            '<img src="' + V.art + '" class="char-drop" style="height:118px;margin-bottom:-8px;" />' +
          '</div>' +
        '</div>' +
      '</div>' +
      brandFooter(brand, { style: "glass", showDisclaimer: true, compact: true }) +
    '</div>';
  }
