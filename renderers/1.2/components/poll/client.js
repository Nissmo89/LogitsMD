window.LogitsComponents ||= {};

window.LogitsComponents.poll = ({p, n: n0, polls, seed}, {h, timeline}) => {
  // seeded (mulberry32), so every replay and every learner sees the same polls
  const random = a => () => {
    a = a + 0x6D2B79F5 | 0;
    let x = Math.imul(a ^ a >>> 15, 1 | a);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x;
    return ((x ^ x >>> 14) >>> 0) / 4294967296;
  };
  let n = n0, data = [], shown = -1, selected = null;

  function sample() {
    const next = random(seed);
    data = Array.from({length: polls}, () => {
      const people = Array.from({length: n}, () => next() < p);
      return {people, yes: people.filter(Boolean).length};
    });
  }

  const stage = h('div', {class: 'poll-stage'});
  const status = h('p', {class: 'poll-status', 'aria-live': 'polite'});
  const pct = x => `${Math.round(x * 100)}%`;

  function render() {
    const current = selected ?? shown - 1;
    const W = 640, cols = 40, gap = 14, rows = Math.ceil(n / cols), top = 16;
    const gridH = rows * gap, axis = top + gridH + 170;
    const x = share => 40 + share * 560;
    const counts = {};
    let most = 1;
    data.forEach(d => { most = Math.max(most, counts[d.yes] = (counts[d.yes] || 0) + 1); });
    const dy = Math.min(13, 130 / most), r = Math.max(1.5, Math.min(dy / 2 - 0.3, 280 / n));

    let out = '';
    const left = (W - (Math.min(n, cols) - 1) * gap) / 2;
    for (let i = 0; i < n; i++) {
      const state = current < 0 ? 'poll-unasked' : data[current].people[i] ? 'poll-yes' : 'poll-no';
      out += `<circle class="${state}" cx="${left + (i % cols) * gap}" cy="${top + Math.floor(i / cols) * gap}" r="4.6"/>`;
    }
    out += `<line class="poll-axis" x1="${x(0)}" y1="${axis}" x2="${x(1)}" y2="${axis}"/>`;
    for (let k = 0; k <= 10; k++) out += `<text class="poll-tick" x="${x(k / 10)}" y="${axis + 18}">${k * 10}%</text>`;
    out += `<line class="poll-truth" x1="${x(p)}" y1="${axis - 142}" x2="${x(p)}" y2="${axis}"/><text class="poll-tick" x="${x(p)}" y="${axis - 148}">truth ${pct(p)}</text>`;

    const height = {};
    for (let i = 0; i < shown; i++) {
      const {yes} = data[i], level = height[yes] = (height[yes] || 0) + 1;
      const cls = i === current ? 'poll-dot poll-current' : 'poll-dot';
      out += `<circle class="${cls}" data-poll="${i}" cx="${x(yes / n)}" cy="${axis - dy * (level - 0.5) - 1}" r="${r}" tabindex="0" role="button" aria-label="poll ${i + 1}: ${pct(yes / n)}"/>`;
    }
    stage.innerHTML = `<svg viewBox="0 0 ${W} ${axis + 28}" role="group" aria-label="Sample of people above a dot plot of poll results">${out}</svg>`;

    if (current < 0) status.textContent = `${n} people per poll. Press play.`;
    else {
      const {yes} = data[current];
      let text = `poll ${current + 1} of ${polls}: ${yes} of ${n} said yes = ${pct(yes / n)}`;
      if (shown === polls && selected === null) {
        const mean = data.reduce((s, d) => s + d.yes / n, 0) / polls;
        const spread = Math.sqrt(data.reduce((s, d) => s + (d.yes / n - mean) ** 2, 0) / polls);
        text = `spread of these ${polls} polls: ${(spread * 100).toFixed(1)} points. Theory: ${(Math.sqrt(p * (1 - p) / n) * 100).toFixed(1)}`;
      }
      status.textContent = text;
    }
  }

  const draw = t => {
    const count = Math.min(polls, Math.floor(t * polls + 1e-9));
    if (count === shown) return;   // redraw only when a new poll lands
    shown = count;
    selected = null;
    render();
  };

  sample();
  const clock = timeline(stage, {duration: Math.min(12, Math.max(2, polls * 0.3)), draw});
  const pick = event => {
    const index = event.target.getAttribute('data-poll');
    if (index === null) return;
    clock.pause();
    selected = Number(index);
    render();
    stage.querySelector(`[data-poll="${index}"]`).focus({preventScroll: true});
  };
  stage.addEventListener('click', pick);
  stage.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event); }
  });

  const size = h('b', {text: String(n)});
  const slider = h('input', {
    type: 'range', min: '5', max: '200', step: '5', value: String(n), 'aria-label': 'People per poll',
    oninput: e => {
      clock.pause();
      n = Number(e.target.value);
      size.textContent = String(n);
      selected = null;
      sample();
      shown = polls;   // show the whole pile at once, so its width is easy to compare
      render();
    }
  });

  return h('div', {class: 'poll'},
    stage, status,
    h('div', {class: 'poll-controls'}, clock.button,
      h('label', {class: 'poll-size'}, h('span', {text: 'people per poll'}), slider, size)));
};
