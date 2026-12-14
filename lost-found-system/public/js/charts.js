/* charts.js — dependency-free canvas charts (bar, donut, line) */
const Chart = (() => {
  const COLORS = ['#1a7a4d', '#1d5c9e', '#b8860b', '#b3261e', '#6a4c93', '#0e7c86', '#c2185b', '#5d4037', '#455a64', '#7cb342'];

  function prep(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 500, h = rect.height || 240;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  const fmt = (n) => Number.isInteger(n) ? String(n) : n.toFixed(1);

  function bar(canvas, { labels, values, series, title }) {
    const { ctx, w, h } = prep(canvas);
    const multi = Array.isArray(values[0]);
    const pad = { l: 34, r: 10, t: 20, b: 64 };
    const max = Math.max(1, ...values.flat());
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    // grid
    ctx.strokeStyle = '#e5ebef'; ctx.fillStyle = '#63788a'; ctx.font = '11px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ch - (ch * i / 4);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(fmt(max * i / 4), pad.l - 5, y + 4);
    }
    const n = labels.length;
    const slot = cw / n;
    const barW = multi ? Math.min(26, slot / (values.length + 1)) : Math.min(44, slot * 0.6);
    labels.forEach((lb, i) => {
      const cx = pad.l + slot * i + slot / 2;
      if (multi) {
        values.forEach((serie, s) => {
          const v = serie[i] || 0;
          const bh = ch * v / max;
          const x = cx - (values.length * barW) / 2 + s * barW;
          ctx.fillStyle = COLORS[s % COLORS.length];
          ctx.fillRect(x + 1, pad.t + ch - bh, barW - 2, bh);
        });
      } else {
        const v = values[i], bh = ch * v / max;
        ctx.fillStyle = COLORS[0];
        ctx.fillRect(cx - barW / 2, pad.t + ch - bh, barW, bh);
        ctx.fillStyle = '#1c2b36'; ctx.textAlign = 'center'; ctx.font = 'bold 11px sans-serif';
        if (v > 0) ctx.fillText(v, cx, pad.t + ch - bh - 4);
      }
      ctx.fillStyle = '#63788a'; ctx.font = '11px sans-serif';
      const words = String(lb).split(' ');
      let line = '';
      let yy = h - pad.b + 14;
      words.forEach(wd => {
        if ((line + ' ' + wd).length > 14) { ctx.fillText(line, cx, yy); yy += 12; line = wd; }
        else line = line ? line + ' ' + wd : wd;
      });
      ctx.fillText(line, cx, yy);
    });
    if (multi && series) legend(canvas, series, COLORS);
  }

  function donut(canvas, { labels, values, title }) {
    const { ctx, w, h } = prep(canvas);
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const cx = Math.min(w * 0.32, 150), cy = h / 2, r = Math.min(cy - 18, 88), ir = r * 0.58;
    let a0 = -Math.PI / 2;
    values.forEach((v, i) => {
      if (!v) return;
      const a1 = a0 + 2 * Math.PI * v / total;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, a0, a1); ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length]; ctx.fill();
      a0 = a1;
    });
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.arc(cx, cy, ir, 0, 2 * Math.PI); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#1c2b36'; ctx.textAlign = 'center'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText(total, cx, cy + 2);
    ctx.font = '10px sans-serif'; ctx.fillStyle = '#63788a'; ctx.fillText('TOTAL', cx, cy + 16);
    // right-side list
    ctx.textAlign = 'left'; ctx.font = '12px sans-serif';
    let y = Math.max(26, cy - (labels.length * 18) / 2);
    labels.forEach((lb, i) => {
      if (!values[i]) return;
      ctx.fillStyle = COLORS[i % COLORS.length]; ctx.fillRect(cx + r + 22, y - 9, 11, 11);
      ctx.fillStyle = '#1c2b36';
      ctx.fillText(`${lb}: ${values[i]}`, cx + r + 38, y + 1);
      y += 18;
    });
  }

  function line(canvas, { labels, series, title }) {
    const { ctx, w, h } = prep(canvas);
    const pad = { l: 34, r: 12, t: 18, b: 30 };
    const cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
    const all = series.flatMap(s => s.values);
    const max = Math.max(1, ...all);
    ctx.strokeStyle = '#e5ebef'; ctx.fillStyle = '#63788a'; ctx.font = '11px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ch - ch * i / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(fmt(max * i / 4), pad.l - 5, y + 4);
    }
    ctx.textAlign = 'center';
    labels.forEach((lb, i) => {
      const x = pad.l + (labels.length === 1 ? cw / 2 : cw * i / (labels.length - 1));
      ctx.fillText(lb, x, h - 8);
    });
    series.forEach((s, si) => {
      ctx.strokeStyle = COLORS[si % COLORS.length]; ctx.lineWidth = 2;
      ctx.beginPath();
      s.values.forEach((v, i) => {
        const x = pad.l + (labels.length === 1 ? cw / 2 : cw * i / (labels.length - 1));
        const y = pad.t + ch - ch * v / max;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      s.values.forEach((v, i) => {
        const x = pad.l + (labels.length === 1 ? cw / 2 : cw * i / (labels.length - 1));
        const y = pad.t + ch - ch * v / max;
        ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 2 * Math.PI);
        ctx.fillStyle = COLORS[si % COLORS.length]; ctx.fill();
      });
    });
    legend(canvas, series.map(s => s.name), COLORS);
  }

  function legend(canvas, names, colors) {
    let host = canvas.nextElementSibling;
    if (!host || !host.classList.contains('legend')) {
      host = document.createElement('div');
      host.className = 'legend';
      canvas.after(host);
    }
    host.innerHTML = names.map((n, i) =>
      `<span><i style="background:${colors[i % colors.length]}"></i>${n}</span>`).join('');
  }

  return { bar, donut, line };
})();