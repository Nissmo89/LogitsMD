window.LogitsComponents ||= {};

window.LogitsComponents.projection = ({a, b}, {h}) => {
  const vec = {a: [...a], b: [...b]};
  const PX = 70;   // one unit
  let X = 5, Y = 4, dragging = null;
  const fit = () => {   // grow the view only when a tip would leave it
    const k = Math.max(1, ...Object.values(vec).flatMap(([x, y]) => [Math.abs(x) / 4.5, Math.abs(y) / 3.5]));
    X = Math.ceil(5 * k);
    Y = Math.ceil(4 * k);
  };

  const stage = h('div', {class: 'projection-stage'});
  const readout = label => {
    const value = h('b');
    return [value, h('span', {class: 'readout'}, h('span', {class: 'readout-label', text: label}), value)];
  };
  const [dotValue, dotNode] = readout('a · b');
  const [kValue, kNode] = readout('k');
  const [pValue, pNode] = readout('p = k a');
  const [checkValue, checkNode] = readout('a · e');
  const fmt = n => String(+n.toFixed(2));

  const inputs = {a: [], b: []};
  const field = name => h('div', {class: `projection-field projection-field-${name}`},
    h('span', {text: name}),
    [0, 1].map(i => (inputs[name][i] = h('input', {
      type: 'number', step: '0.1', inputmode: 'decimal', value: String(vec[name][i]),
      'aria-label': `${name} ${i ? 'y' : 'x'}`,
      oninput: e => {
        const n = e.target.value === '' ? NaN : Number(e.target.value);
        if (!Number.isFinite(n)) return;
        vec[name][i] = n;
        fit();
        draw();
      }
    }))));

  function draw() {
    const [ax, ay] = vec.a, [bx, by] = vec.b;
    const aa = ax * ax + ay * ay, dot = ax * bx + ay * by;
    const k = aa ? dot / aa : 0, p = [k * ax, k * ay], e = [bx - p[0], by - p[1]];
    const u = PX * 5 / X, W = X * u, H = Y * u, pad = 16;
    const at = (x, y) => [x * u, -y * u];
    const line = (from, to, cls) => `<line class="${cls}" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}"/>`;
    const arrow = (v, cls, label) => {
      const [ex, ey] = at(...v), len = Math.hypot(ex, ey);
      if (len < 1) return '';
      const ux = ex / len, uy = ey / len, head = Math.min(8, len);
      const x = ex - ux * head, y = ey - uy * head;
      return `<g class="${cls}">${line([0, 0], [x, y], '')}<polygon points="${ex},${ey} ${x - uy * 3.5},${y + ux * 3.5} ${x + uy * 3.5},${y - ux * 3.5}"/>` +
        `<text x="${ex + 10}" y="${ey - 10}">${label}</text></g>`;
    };

    let out = '';
    for (let i = -X; i <= X; i++) out += line([i * u, -H], [i * u, H], i ? 'projection-base' : 'projection-axis');
    for (let i = -Y; i <= Y; i++) out += line([-W, -i * u], [W, -i * u], i ? 'projection-base' : 'projection-axis');
    if (aa) {
      const far = (X + Y) * 2 / Math.sqrt(aa);
      out += line(at(-ax * far, -ay * far), at(ax * far, ay * far), 'projection-span');
    }
    out += arrow(vec.a, 'projection-a', 'a') + arrow(p, 'projection-p', 'p') + arrow(vec.b, 'projection-b', 'b');
    const elen = Math.hypot(...e);
    if (aa && elen > 1e-9) {
      out += line(at(...p), at(...vec.b), 'projection-error');
      // right-angle mark: one step along the line (towards the origin), one along the error
      const s = Math.min(12 / u, elen / 2), dir = k < 0 ? 1 : -1, n = Math.sqrt(aa);
      const along = [ax / n * s * dir, ay / n * s * dir], up = [e[0] / elen * s, e[1] / elen * s];
      out += `<polyline class="projection-corner" points="${[[p[0] + along[0], p[1] + along[1]], [p[0] + along[0] + up[0], p[1] + along[1] + up[1]], [p[0] + up[0], p[1] + up[1]]].map(c => at(...c)).join(' ')}"/>`;
    }
    for (const name of ['a', 'b']) {
      const [x, y] = at(...vec[name]);
      out += `<circle class="projection-handle projection-handle-${name}" data-v="${name}" cx="${x}" cy="${y}" r="9"/>`;
    }
    stage.innerHTML = `<svg viewBox="${-W - pad} ${-H - pad} ${2 * (W + pad)} ${2 * (H + pad)}" role="img" aria-label="Projection of b onto the line through a">${out}</svg>`;

    dotValue.textContent = fmt(dot);
    kValue.textContent = aa ? fmt(k) : 'none';
    pValue.textContent = aa ? `(${fmt(p[0])}, ${fmt(p[1])})` : 'none';
    checkValue.textContent = aa ? fmt(ax * e[0] + ay * e[1]) : 'none';
  }

  // the stage survives redraws, so it holds the pointer capture
  const move = event => {
    const svg = stage.firstElementChild;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const u = PX * 5 / X, snap = (n, max) => Math.max(-max, Math.min(max, Math.round(n * 10) / 10));
    vec[dragging] = [snap(point.x / u, X), snap(-point.y / u, Y)];
    vec[dragging].forEach((n, i) => { inputs[dragging][i].value = String(n); });
    draw();
  };
  stage.addEventListener('pointerdown', event => {
    const name = event.target.getAttribute('data-v');
    if (!name) return;
    dragging = name;
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  stage.addEventListener('pointermove', event => { if (dragging) move(event); });
  for (const type of ['pointerup', 'pointercancel'])
    stage.addEventListener(type, () => { dragging = null; });

  fit();
  draw();
  return h('div', {class: 'projection'},
    stage,
    h('div', {class: 'projection-fields'}, field('a'), field('b')),
    h('div', {class: 'projection-readouts'}, dotNode, kNode, pNode, checkNode));
};
