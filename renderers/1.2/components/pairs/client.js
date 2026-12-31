window.LogitsComponents ||= {};

window.LogitsComponents.pairs = ({n: n0}, {h, timeline}) => {
  let n = n0, now = 0, selected = null, hovered = null;   // a pair index; `pairs` means the lone middle
  const stage = h('div', {
    class: 'pairs-stage', tabindex: '0', role: 'group',
    'aria-label': 'Half circles joining pairs of numbers. Click one, or use the arrow keys.'
  });
  const tip = h('div', {class: 'pairs-tip', hidden: true, 'aria-live': 'polite'});
  const status = h('p', {class: 'pairs-status'});

  const geometry = () => {
    const unit = 640 / Math.max(n - 1, 8), span = (n - 1) * unit;
    const left = (688 - span) / 2, base = span / 2 + 44;
    return {unit, left, base, cx: left + span / 2, height: base + 30, x: k => left + (k - 1) * unit};
  };
  const last = () => Math.floor(n / 2) + n % 2 - 1;   // highest selectable index

  function render(t) {
    now = t;
    const pairs = Math.floor(n / 2), odd = n % 2, at = t * (pairs + odd);
    const part = i => Math.max(0, Math.min(1, at - i));
    const {unit, base, cx, height, x} = geometry();

    let arcs = '', marks = '';
    // the selected and hovered arcs go last, so they sit on top
    const order = Array.from({length: pairs}, (_, i) => i).sort((i, j) => (i === selected) - (j === selected) || (i === hovered) - (j === hovered));
    for (const i of order) {
      const a = i + 1, b = n - i, r = (b - a) * unit / 2;
      const k = i === selected ? 1 : part(i);
      const state = i === selected ? ' pairs-selected' : i === hovered ? ' pairs-hovered' : '';
      arcs += `<path class="pairs-track" d="M ${x(a)} ${base} A ${r} ${r} 0 0 1 ${x(b)} ${base}"/>`;
      if (!k) continue;
      // two halves grow from both numbers and meet at the top
      for (const [from, sweep] of [[x(a), 1], [x(b), 0]])
        arcs += `<path class="pairs-arc${state}" pathLength="1" stroke-dasharray="${k} 1" d="M ${from} ${base} A ${r} ${r} 0 0 ${sweep} ${cx} ${base - r}"/>`;
    }
    if (odd) {
      const state = selected === pairs ? ' pairs-selected' : hovered === pairs ? ' pairs-hovered' : part(pairs) ? ' pairs-drawn' : '';
      arcs += `<circle class="pairs-middle${state}" cx="${cx}" cy="${base}" r="4"/>`;
    }

    // label every number when there is room, otherwise every 5th or 10th, plus the selected pair
    const every = unit >= 24 ? 1 : unit >= 12 ? 5 : 10;
    const chosen = selected === null ? [] : selected === pairs ? [(n + 1) / 2] : [selected + 1, n - selected];
    for (let v = 1; v <= n; v++) {
      const picked = chosen.includes(v);
      const tick = every === 1 || v === 1 || v === n || (v % every === 0 && n - v >= every / 2);
      if (!picked && (!tick || chosen.some(c => Math.abs(c - v) * unit < 24))) continue;
      marks += `<text class="pairs-number${picked ? ' pairs-picked' : ''}" x="${x(v)}" y="${base + 22}">${v}</text>`;
    }
    stage.innerHTML = `<svg viewBox="0 0 688 ${height}" aria-hidden="true">${arcs}${marks}</svg>`;
    stage.append(tip);

    if (selected === null) tip.hidden = true;
    else {
      const r = selected === pairs ? 0 : (n - 1 - 2 * selected) * unit / 2;
      tip.textContent = selected === pairs ? `${(n + 1) / 2} has no partner` : `${selected + 1} + ${n - selected} = ${n + 1}`;
      tip.style.top = `${(base - r) / height * 100}%`;
      tip.hidden = false;
    }

    const total = n * (n + 1) / 2;
    const rest = odd ? ` + ${(n + 1) / 2}` : '';
    status.textContent = t >= 1 ? `${pairs} ${pairs === 1 ? 'pair' : 'pairs'} × ${n + 1}${rest} = ${total}`
      : `${Math.min(pairs, Math.floor(at + 1e-9))} of ${pairs} pairs drawn`;
  }

  // Thin arcs are hard to hit, so take whichever is nearest to the pointer.
  function nearest(event) {
    const svg = stage.querySelector('svg');
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const {unit, left, base, cx} = geometry(), pairs = Math.floor(n / 2);
    if (point.y > base + 8) {   // on the number row
      const v = Math.round((point.x - left) / unit) + 1;
      return v >= 1 && v <= n ? Math.min(v, n + 1 - v) - 1 : null;
    }
    const d = Math.hypot(point.x - cx, point.y - base), outer = (n - 1) * unit / 2;
    const reach = Math.max(14, unit / 2);
    if (n % 2 && d < Math.max(unit / 2, 7)) return pairs;
    const i = Math.max(0, Math.min(pairs - 1, Math.round((outer - d) / unit)));
    return Math.abs(d - (outer - i * unit)) <= reach ? i : null;
  }

  const seconds = Math.min(9, (Math.floor(n / 2) + n % 2) * 0.9);
  const clock = timeline(stage, {duration: seconds, draw: render});

  const hover = i => { if (i !== hovered) { hovered = i; render(now); } };
  stage.addEventListener('click', event => {
    const i = nearest(event);
    selected = i === selected ? null : i;
    render(now);
  });
  stage.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') hover(nearest(event)); });
  stage.addEventListener('pointerleave', () => hover(null));
  stage.addEventListener('keydown', event => {
    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
    if (event.key === 'Escape') selected = null;
    else if (step) selected = selected === null ? 0 : Math.max(0, Math.min(last(), selected + step));
    else return;
    event.preventDefault();
    render(now);
  });

  const size = h('b', {text: String(n)});
  const slider = h('input', {
    type: 'range', min: '2', max: '100', step: '1', value: String(n), 'aria-label': 'n',
    oninput: e => {
      clock.pause();
      n = Number(e.target.value);
      size.textContent = String(n);
      selected = hovered = null;
      render(1);   // show the finished picture while sliding
    }
  });

  return h('div', {class: 'pairs'},
    stage, status,
    h('div', {class: 'pairs-controls'}, clock.button,
      h('label', {class: 'pairs-size'}, h('span', {text: 'n'}), slider, size)));
};
