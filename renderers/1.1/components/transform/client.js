window.LogitsComponents ||= {};

window.LogitsComponents.transform = ({a, v}, {h}) => {
  const A = a.flat();   // [p, q, r, s], edited by the inputs
  const det = () => { const d = A[0] * A[3] - A[1] * A[2]; return Math.abs(d) < 1e-9 ? 0 : d; };
  const rank = () => det() ? 2 : A.some(n => n) ? 1 : 0;
  let t = 0, frame = 0;   // 0 shows A, 1 shows A inverse applied on top of it (the identity)

  const stage = h('div', {class: 'transform-stage'});
  const readout = label => {
    const value = h('b');
    return [value, h('span', {class: 'readout'}, h('span', {class: 'readout-label', text: label}), value)];
  };
  const [detValue, detNode] = readout('det A');
  const [rankValue, rankNode] = readout('rank');
  const button = h('button', {type: 'button', class: 'btn'});
  const inputs = A.map((n, i) => h('input', {
    type: 'number', step: '0.1', inputmode: 'decimal', value: String(n), class: 'transform-cell',
    'aria-label': `A row ${(i >> 1) + 1} column ${(i & 1) + 1}`,
    oninput: e => {
      const next = e.target.value === '' ? NaN : Number(e.target.value);
      if (!Number.isFinite(next)) return;
      cancelAnimationFrame(frame);
      A[i] = next;
      t = 0;
      draw();
    }
  }));

  function draw() {
    const [p, q, r, s] = A, d = det();
    // view is 8 x 6 units, growing only when the image of the unit square would leave it
    const half = Math.max(1, Math.abs(p) / 4, Math.abs(q) / 4, Math.abs(p + q) / 4, Math.abs(r) / 3, Math.abs(s) / 3, Math.abs(r + s) / 3);
    const X = Math.ceil(4 * half), Y = Math.ceil(3 * half), U = 80 * 4 / X;
    const W = 4 * 80, H = Y * U, pad = 16;
    const m = [p + (1 - p) * t, q * (1 - t), r * (1 - t), s + (1 - s) * t];
    const via = (k, x, y) => [(k[0] * x + k[1] * y) * U, -(k[2] * x + k[3] * y) * U];
    const at = (x, y) => via(m, x, y);
    const line = (from, to, cls) => `<line class="${cls}" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"/>`;
    const square = (map, cls) => `<polygon class="${cls}" points="${[[0, 0], [1, 0], [1, 1], [0, 1]].map(c => map(...c)).join(' ')}"/>`;
    const arrow = (x, y, cls, label, sub) => {
      const [ex, ey] = at(x, y), len = Math.hypot(ex, ey);
      if (len < 1) return '';
      const ux = ex / len, uy = ey / len, head = Math.min(8, len);
      const bx = ex - ux * head, by = ey - uy * head;
      return `<g class="${cls}">${line([0, 0], [bx, by], '')}<polygon points="${ex},${ey} ${bx - uy * 3.5},${by + ux * 3.5} ${bx + uy * 3.5},${by - ux * 3.5}"/>` +
        `<text x="${ex + 10}" y="${ey - 12}">${label}<tspan dy="4">${sub}</tspan></text></g>`;
    };

    let out = `<clipPath id="${id}"><rect x="${-W - pad}" y="${-H - pad}" width="${2 * (W + pad)}" height="${2 * (H + pad)}"/></clipPath><g clip-path="url(#${id})">`;
    for (let k = -X; k <= X; k++) out += line([k * U, -H], [k * U, H], k ? 'transform-base' : 'transform-axis');
    for (let k = -Y; k <= Y; k++) out += line([-W, -k * U], [W, -k * U], k ? 'transform-base' : 'transform-axis');
    for (let k = -3; k <= 3; k++) out += line(at(k, -3), at(k, 3), 'transform-grid') + line(at(-3, k), at(3, k), 'transform-grid');
    out += square(at, 'transform-area');
    if (d) out += square((x, y) => via([s / d, -q / d, -r / d, p / d], x, y), 'transform-inverse');
    out += arrow(1, 0, 'transform-e1', 'Ae', '1') + arrow(0, 1, 'transform-e2', 'Ae', '2');
    if (v.length) out += arrow(v[0], v[1], 'transform-v', 'Av', '');
    stage.innerHTML = `<svg viewBox="${-W - pad} ${-H - pad} ${2 * (W + pad)} ${2 * (H + pad)}" role="img" aria-label="The plane transformed by the matrix">${out}</g></svg>`;

    detValue.textContent = d && Math.abs(d) < 0.01 ? d.toPrecision(2) : d.toFixed(2);
    rankValue.textContent = String(rank());
    button.disabled = !d;
    button.textContent = !d ? 'no A⁻¹' : t === 1 ? 'back to A' : 'apply A⁻¹';
  }

  function run(target) {
    cancelAnimationFrame(frame);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { t = target; draw(); return; }
    const from = t, start = performance.now(), time = 1400 * Math.abs(target - from);
    const step = now => {
      const k = time ? Math.max(0, Math.min(1, (now - start) / time)) : 1;
      t = from + (target - from) * k * k * (3 - 2 * k);
      draw();
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  const id = `transform-clip-${Math.random().toString(36).slice(2, 8)}`;
  button.addEventListener('click', () => run(t === 1 ? 0 : 1));
  draw();

  return h('div', {class: 'transform'},
    stage,
    h('div', {class: 'transform-matrix'}, inputs),
    button,
    h('div', {class: 'transform-readouts'}, detNode, rankNode));
};
