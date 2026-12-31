(() => {
const L = JSON.parse(document.getElementById('lesson').textContent);
const META = L.meta || {};
const root = document.getElementById('app');

// Lucide-style inline icons (MIT/ISC). Kept as path data so pages need no icon font.
const ICONS = {
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'circle-x': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  lightbulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  'book-open': '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  'circle-play': '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/>',
  'external-link': '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>'
};
const icon = (name, size = 16) =>
  `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// One clock for every animation. draw(t) gets t from 0 to 1 and must depend only on t,
// which is what makes replay, pause and reduced motion free.
// Returns {button, play, pause}. Plays once when `watch` first scrolls into view.
function timeline(watch, {duration, draw}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t = 0, frame = 0, last = 0, playing = false, started = false;
  const button = h('button', {type: 'button', class: 'btn btn-sm timeline-btn'});
  const label = () => {
    button.innerHTML = playing ? '<span>Pause</span>'
      : t >= 1 ? `${icon('rotate-ccw', 13)}<span>Replay</span>` : '<span>Play</span>';
  };
  const tick = now => {
    t = Math.min(1, t + Math.max(0, now - last) / (duration * 1000));
    last = now;
    draw(t);
    if (t < 1) frame = requestAnimationFrame(tick);
    else { playing = false; label(); }
  };
  function pause() {
    started = true;
    cancelAnimationFrame(frame);
    playing = false;
    label();
  }
  function play() {
    pause();
    if (t >= 1) t = 0;
    if (still) t = 1;
    else { playing = true; last = performance.now(); frame = requestAnimationFrame(tick); }
    draw(t);
    label();
  }
  button.addEventListener('click', () => (playing ? pause() : play()));
  t = still ? 1 : 0;
  draw(t);
  label();
  if (!still) new IntersectionObserver((entries, observer) => {
    if (!entries.some(e => e.isIntersecting)) return;
    observer.disconnect();
    if (!started) play();
  }, {threshold: 0.4}).observe(watch);
  return {button, play, pause};
}

// Drives kg params through the ::animate steps, one after another.
function animateGraph(view, host, steps) {
  const total = steps.reduce((sum, s) => sum + s.duration, 0);
  const draw = t => {
    const values = {};
    for (const s of steps) if (!(s.param in values)) values[s.param] = s.from;
    let start = 0;
    for (const s of steps) {
      const k = Math.min(1, (t * total - start) / s.duration);
      if (k > 0) values[s.param] = s.from + (s.to - s.from) * k * k * (3 - 2 * k);
      start += s.duration;
    }
    for (const [name, value] of Object.entries(values)) view.model.updateParam(name, value);
  };
  const clock = timeline(host, {duration: total, draw});
  host.addEventListener('pointerdown', clock.pause);   // the learner takes over
  return clock;
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const safeHref = u => {
  try {
    const url = new URL(String(u));
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
};
const capitalize = s => { const t = String(s ?? ''); return t.charAt(0).toUpperCase() + t.slice(1); };

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c);
  return node;
}

// Public bridge: CustomEvents on this window, mirrored to the parent frame via postMessage.
// A host can also inject window.Logits = {getState(meta), submit(payload), reset(meta)}.
const BRIDGE_SOURCE = 'logitsmd';
const adapter = window.Logits && typeof window.Logits === 'object' ? window.Logits : null;
const emit = (type, detail) => {
  window.dispatchEvent(new CustomEvent(type, {detail}));
  if (window.parent && window.parent !== window) {
    try { window.parent.postMessage({source: BRIDGE_SOURCE, type, detail}, '*'); } catch {}
  }
};
const reportError = error => {
  const message = error && error.message ? error.message : String(error);
  emit('logitserror', {lesson: String(META.id ?? ''), message});
};
const NAMES = {
  concept: 'Concept',
  playground: 'Playground',
  example: 'Worked example',
  practice: 'Practice',
  further: 'Further learning'
};

const lessonVersion = Number(META.version) > 0 ? Number(META.version) : 1;
const practiceMetas = L.blocks
  .map((b, blockIndex) => b.kind === 'practice' ? {b, blockIndex} : null)
  .filter(Boolean)
  .map(({b, blockIndex}, practiceIndex) => ({
    id: String(b.id || `practice-${blockIndex}`),
    index: practiceIndex,
    type: b.type
  }));
const LESSON_META = {
  schema: 1,
  lesson: {
    id: String(META.id ?? ''),
    title: String(META.title ?? ''),
    difficulty: META.difficulty == null ? null : String(META.difficulty),
    track: META.track == null ? null : String(META.track),
    version: lessonVersion
  },
  practices: practiceMetas
};

const cards = [];
let titleCheck, resetBtn;

function sectionHead(text, iconName) {
  return h('h2', {class: 'section-label'},
    iconName ? h('span', {class: 'section-icon', 'aria-hidden': 'true', html: icon(iconName, 16)}) : null,
    h('span', {text}));
}

function refreshProgress() {
  const states = cards.map(c => c.state());
  const solved = states.filter(s => s.solved).length;
  titleCheck.hidden = !(cards.length && solved === cards.length);
  resetBtn.disabled = !states.some(s => s.touched);
}

function renderHeader() {
  const head = h('header', {class: 'lesson-head'});

  const backHref = safeHref(META.backHref);
  if (backHref) {
    head.append(h('a', {
      class: 'back-link', href: backHref,
      html: `${icon('arrow-left', 14)}<span>${esc(META.backLabel || 'All math problems')}</span>`
    }));
  }

  const metaRow = h('div', {class: 'lesson-meta'});
  const level = String(META.difficulty ?? '').toLowerCase();
  metaRow.append(h('span', {
    class: 'pill pill-difficulty',
    dataset: {level: ['easy', 'medium', 'hard'].includes(level) ? level : 'other'},
    title: `Difficulty: ${capitalize(META.difficulty)}`,
    html: `<span class="dot" aria-hidden="true"></span><span>${esc(capitalize(META.difficulty))}</span>`
  }));
  if (META.track) metaRow.append(h('span', {class: 'pill pill-track', text: String(META.track)}));
  const prereqHref = safeHref(META.prereqHref);
  if (prereqHref) {
    metaRow.append(h('a', {
      class: 'btn btn-sm prereq-link', href: prereqHref,
      text: String(META.prereqLabel || 'What do I need first?')
    }));
  }

  titleCheck = h('span', {
    class: 'title-check', title: 'All practice complete', hidden: true,
    html: `${icon('circle-check', 24)}<span class="sr-only">Lesson complete</span>`
  });
  resetBtn = h('button', {
    class: 'btn btn-sm reset-btn', type: 'button', disabled: true,
    html: `${icon('rotate-ccw', 14)}<span>Reset progress</span>`
  });
  resetBtn.addEventListener('click', () => {
    if (resetBtn.disabled) return;
    cards.forEach(c => c.reset());
    refreshProgress();
    emit('logitsreset', {lesson: String(META.id ?? ''), lessonMeta: LESSON_META});
    if (adapter && typeof adapter.reset === 'function') {
      Promise.resolve()
        .then(() => adapter.reset(LESSON_META))
        .then(result => { if (result) applyState(result); })
        .catch(reportError);
    }
  });

  const title = h('h1', {class: 'lesson-title'},
    h('span', {class: 'title-text', text: String(META.title ?? '')}), titleCheck);
  head.append(metaRow, h('div', {class: 'lesson-title-row'}, title, resetBtn));
  return head;
}

const concept = b => h('section', {class: 'block card concept'},
  sectionHead(NAMES.concept),
  h('div', {class: 'prose', html: b.html}));

function playground(b) {
  const host = h('div', {class: 'kg'});
  const bar = h('div', {class: 'readouts'});
  const node = h('section', {class: 'block card playground'},
    sectionHead(NAMES.playground),
    h('div', {class: 'prose playground-caption', html: b.html}),
    b.kg && host, bar);

  const mount = () => {   // KGJS needs the host attached to measure width
    if (!b.kg) return;
    const view = new KG.View(host, structuredClone(b.kg));
    const cells = b.readouts.map(r => {
      const value = h('b');
      bar.append(h('span', {class: 'readout'},
        h('span', {class: 'readout-label', text: r.label}), value));
      return [r, value];
    });
    const update = () => cells.forEach(([r, v]) => {
      const n = Number(view.model.currentCalcValues[r.value]);
      v.textContent = Number.isFinite(n) ? n.toFixed(r.digits) : '—';
    });
    view.model.addUpdateListener({update});
    update();
    if (b.animate) bar.before(h('div', {class: 'timeline-controls'}, animateGraph(view, host, b.animate).button));
    addEventListener('resize', () => view.updateDimensions(), {passive: true});
  };
  return {node, mount};
}

function example(b) {
  return h('section', {class: 'block card example-card'},
    h('details', {class: 'example'},
      h('summary', {class: 'example-summary'},
        h('div', {class: 'example-head'},
          sectionHead(NAMES.example),
          h('div', {class: 'prose example-prompt', html: `<p>${b.title}</p>`})),
        h('span', {class: 'example-chevron', 'aria-hidden': 'true', html: icon('chevron-right', 20)})),
      h('div', {class: 'example-body'},
        h('div', {class: 'prose example-solution', html: b.html}))));
}

function practice(b, blockIndex, index, total, practiceIndex, practiceId) {
  const uid = `practice-${blockIndex}`;
  let solved = false, touched = false, state = 'idle', selected = -1, attempts = 0;
  let radios = [], labels = [], input, check, form, hintBtn, hintPanel;

  const statusIcon = h('span', {class: 'practice-status', 'aria-hidden': 'true', hidden: true});
  const kicker = h('span', {class: 'practice-kicker', id: `${uid}-label`, text: `Practice ${index} of ${total}`});
  const solvedTag = h('span', {class: 'result ok', role: 'status', 'aria-live': 'polite', hidden: true,
    html: `${icon('check', 14)}<span>Solved</span>`});
  const feedback = h('p', {class: 'feedback', role: 'status', 'aria-live': 'polite', hidden: true, text: 'Not quite. Try again.'});
  check = h('button', {
    type: b.type === 'numeric' ? 'submit' : 'button', class: 'btn btn-check', disabled: true,
    text: 'Check answer'
  });

  const card = h('article', {class: 'card practice-card', 'aria-labelledby': `${uid}-label`,
    dataset: {practiceId, practiceIndex: String(practiceIndex), practiceType: b.type}},
    h('div', {class: 'practice-head'},
      h('div', {class: 'practice-main'},
        kicker,
        h('div', {class: 'prose practice-prompt', html: b.html})),
      statusIcon));

  const hasAnswer = () => b.type === 'choice' ? selected >= 0 : input.value.trim().length > 0;

  function syncCheck() {
    check.disabled = solved || !hasAnswer();
  }

  function setState(next) {
    state = next;
    const correct = next === 'correct', incorrect = next === 'incorrect';
    card.classList.toggle('solved', correct);
    card.classList.toggle('wrong', incorrect);
    statusIcon.hidden = next === 'idle';
    statusIcon.className = `practice-status${correct ? ' ok' : incorrect ? ' bad' : ''}`;
    statusIcon.innerHTML = next === 'idle' ? '' : icon(correct ? 'circle-check' : 'circle-x', 20);
    check.hidden = correct;
    solvedTag.hidden = !correct;
    feedback.hidden = !incorrect;
  }

  function grade() {
    touched = true;
    attempts += 1;
    let ok;
    if (b.type === 'choice') {
      ok = selected >= 0 && b.choices[selected].correct;
    } else {
      const raw = input.value.trim(), num = Number(raw);
      ok = raw !== '' && Number.isFinite(num) && Math.abs(num - b.answer) <= b.tolerance;
    }
    if (ok) {
      solved = true;
      if (b.type === 'choice') {
        radios.forEach(r => { r.disabled = true; });
        labels.forEach((l, j) => { l.classList.remove('is-wrong'); l.classList.toggle('is-correct', j === selected); });
      } else {
        input.disabled = true;
        input.classList.remove('wrong');
      }
      setState('correct');
      check.disabled = true;
    } else {
      // Selecting/editing clears the error state; checking again re-applies it.
      if (b.type === 'choice') {
        labels.forEach((l, j) => l.classList.toggle('is-wrong', j === selected));
      } else {
        input.classList.remove('wrong');
        void input.offsetWidth;
        input.classList.add('wrong');
      }
      setState('incorrect');
      syncCheck();
    }
    refreshProgress();
    const submission = {
      lesson: String(META.id ?? ''),
      block: blockIndex,
      correct: ok,
      lessonMeta: LESSON_META,
      practiceId,
      practiceIndex,
      type: b.type,
      selected: b.type === 'choice' ? selected : null,
      answer: b.type === 'numeric' ? input.value.trim() : null,
      attempt: attempts,
      progress: {
        solved: cards.filter(c => c.state().solved).length,
        total: practiceTotal
      }
    };
    emit('logits', submission);
    if (adapter && typeof adapter.submit === 'function') {
      Promise.resolve()
        .then(() => adapter.submit(submission))
        .then(result => { if (result) applyState(result); })
        .catch(reportError);
    }
  }

  if (b.type === 'choice') {
    const group = h('div', {class: 'choices', role: 'radiogroup', 'aria-labelledby': `${uid}-label`});
    b.choices.forEach((c, j) => {
      const radio = h('input', {type: 'radio', class: 'choice-input', name: uid, id: `${uid}-${j}`});
      const label = h('label', {class: 'choice', for: `${uid}-${j}`},
        radio,
        h('span', {class: 'choice-mark', 'aria-hidden': 'true'}),
        h('span', {class: 'choice-body', html: c.html}));
      radio.addEventListener('change', () => {
        if (solved) return;
        selected = j;
        touched = true;
        labels.forEach((l, k) => {
          l.classList.remove('is-wrong', 'is-correct');
          l.classList.toggle('picked', k === j);
        });
        if (state !== 'idle') setState('idle');
        syncCheck();
        refreshProgress();
      });
      radios.push(radio);
      labels.push(label);
      group.append(label);
    });
    check.addEventListener('click', () => { if (!solved && hasAnswer()) grade(); });
    card.append(group);
  } else {
    input = h('input', {
      type: 'text', class: 'numeric-input', inputmode: 'decimal', autocomplete: 'off',
      placeholder: 'Enter your answer', 'aria-label': 'Your answer'
    });
    input.setAttribute('spellcheck', 'false');
    input.addEventListener('input', () => {
      touched = true;
      input.classList.remove('wrong');
      if (state !== 'idle') setState('idle');
      syncCheck();
      refreshProgress();
    });
    form = h('form', {class: 'numeric-row', id: `${uid}-form`, novalidate: true}, input);
    check.setAttribute('form', `${uid}-form`);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!solved && hasAnswer()) grade();
    });
    card.append(form);
  }

  if (b.hint) {
    hintBtn = h('button', {
      type: 'button', class: 'btn btn-sm hint-btn', 'aria-expanded': 'false', 'aria-controls': `${uid}-hint`,
      html: `${icon('lightbulb', 14)}<span>Show hint</span>`
    });
    hintPanel = h('div', {class: 'prose hint-panel', id: `${uid}-hint`, hidden: true, html: b.hint});
    hintBtn.addEventListener('click', () => {
      const open = hintBtn.getAttribute('aria-expanded') !== 'true';
      hintBtn.setAttribute('aria-expanded', String(open));
      hintPanel.hidden = !open;
      hintBtn.innerHTML = `${icon('lightbulb', 14)}<span>${open ? 'Hide hint' : 'Show hint'}</span>`;
    });
  }

  card.append(h('div', {class: 'practice-foot'}, check, solvedTag, hintBtn), feedback);
  if (hintPanel) card.append(hintPanel);

  function reset() {
    solved = false;
    touched = false;
    selected = -1;
    attempts = 0;
    if (b.type === 'choice') {
      radios.forEach(r => { r.disabled = false; r.checked = false; });
      labels.forEach(l => l.classList.remove('picked', 'is-correct', 'is-wrong'));
    } else {
      input.disabled = false;
      input.value = '';
      input.classList.remove('wrong');
    }
    if (hintBtn) {
      hintBtn.setAttribute('aria-expanded', 'false');
      hintBtn.innerHTML = `${icon('lightbulb', 14)}<span>Show hint</span>`;
      hintPanel.hidden = true;
    }
    setState('idle');
    syncCheck();
  }

  function applySaved(saved) {
    if (!saved || typeof saved !== 'object' || touched) return false;
    const status = String(saved.status || '');
    if (!['solved', 'attempted', 'seen'].includes(status)) return false;
    const savedAttempts = Number(saved.attempts);
    const nextAttempts = Number.isFinite(savedAttempts) ? Math.max(0, Math.floor(savedAttempts)) : 0;

    if (b.type === 'choice') {
      const raw = saved.selected;
      const idx = typeof raw === 'number' ? raw
        : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
      if (!Number.isInteger(idx) || idx < 0 || idx >= b.choices.length) return false;
      if (status === 'solved' && !b.choices[idx].correct) return false;
      selected = idx;
      radios[idx].checked = true;
      labels.forEach((l, k) => {
        l.classList.remove('is-wrong', 'is-correct');
        l.classList.toggle('picked', k === idx);
      });
      if (status === 'solved') {
        radios.forEach(r => { r.disabled = true; });
        labels[idx].classList.add('is-correct');
      } else if (status === 'attempted') {
        labels[idx].classList.add('is-wrong');
      }
    } else {
      if (saved.answer == null) return false;
      const raw = String(saved.answer);
      const num = Number(raw.trim());
      if (raw.trim() === '' || !Number.isFinite(num)) return false;
      if (status === 'solved' && Math.abs(num - b.answer) > b.tolerance) return false;
      input.value = raw;
      if (status === 'solved') {
        input.disabled = true;
        input.classList.remove('wrong');
      } else if (status === 'attempted') {
        input.classList.add('wrong');
      }
    }

    attempts = nextAttempts;
    touched = true;
    if (status === 'solved') {
      solved = true;
      setState('correct');
    } else if (status === 'attempted') {
      setState('incorrect');
    } else {
      setState('idle');
    }
    syncCheck();
    return true;
  }

  return {
    node: card,
    id: practiceId,
    block: blockIndex,
    meta: {id: practiceId, index: practiceIndex, type: b.type},
    state: () => ({solved, touched, attempts}),
    reset,
    applySaved
  };
}

function further(b) {
  const ext = () => h('span', {class: 'further-ext', 'aria-hidden': 'true', html: icon('external-link', 13)});
  const list = h('ul', {class: 'further-list'});
  b.links.forEach(l => {
    const url = safeHref(l.url);
    if (!url) return;
    const title = h('p', {class: 'further-title', text: String(l.title)});
    const body = [title];
    if (l.note) body.push(h('p', {class: 'further-note'}, String(l.note), ext()));
    else title.append(ext());
    list.append(h('li', {},
      h('a', {class: 'further-link', href: url, target: '_blank', rel: 'noopener noreferrer'},
        h('span', {class: 'further-icon', 'aria-hidden': 'true', html: icon('circle-play', 16)}),
        h('div', {class: 'further-body'}, body))));
  });
  return h('section', {class: 'block further'}, sectionHead(NAMES.further, 'book-open'), list);
}

root.append(renderHeader());

function applyState(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const state = raw.state && typeof raw.state === 'object' ? raw.state : raw;
  if (state.lessonId != null && String(state.lessonId) !== String(META.id ?? '')) return false;
  if (state.lessonVersion != null && Number(state.lessonVersion) !== lessonVersion) return false;
  const questions = state.questions;
  if (!questions || typeof questions !== 'object' || Array.isArray(questions)) return false;
  let applied = false;
  for (const card of cards) {
    if (!Object.prototype.hasOwnProperty.call(questions, card.id)) continue;
    if (card.applySaved(questions[card.id])) applied = true;
  }
  if (applied) refreshProgress();
  return applied;
}

window.addEventListener('logitsstate', event => {
  applyState(event && event.detail);
});
window.addEventListener('message', event => {
  if (window.parent === window || event.source !== window.parent) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'logitsstate' || data.event === 'logitsstate') {
    applyState(data.detail != null ? data.detail : (data.state != null ? data.state : data));
  }
});

const mounts = [];
const practiceTotal = L.blocks.filter(b => b.kind === 'practice').length;
let practiceSeen = 0, group = null, groupList = null;

L.blocks.forEach((b, i) => {
  if (b.kind === 'practice') {
    if (!group) {
      groupList = h('div', {class: 'practice-list'});
      group = h('section', {class: 'block practice-group'}, sectionHead(NAMES.practice), groupList);
      root.append(group);
    }
    practiceSeen++;
    const meta = practiceMetas[practiceSeen - 1];
    const p = practice(b, i, practiceSeen, practiceTotal, meta.index, meta.id);
    groupList.append(p.node);
    cards.push(p);
    return;
  }
  group = null;
  if (b.kind === 'concept') root.append(concept(b));
  else if (b.kind === 'playground') { const p = playground(b); root.append(p.node); mounts.push(p.mount); }
  else if (b.kind === 'example') root.append(example(b));
  else if (b.kind === 'further') root.append(further(b));
});

refreshProgress();

// Typeset after all markup (including hidden hints) is attached.
root.querySelectorAll('code.language-math').forEach(c => {
  const display = c.classList.contains('math-display'), out = h(display ? 'div' : 'span');
  katex.render(c.textContent, out, {displayMode: display, throwOnError: false});
  (display ? c.closest('pre') || c : c).replaceWith(out);
});

mounts.forEach(m => m());

// Announce the lesson metadata, then ask the host (adapter or event bridge) for saved state.
emit('logitsinit', LESSON_META);
if (adapter && typeof adapter.getState === 'function') {
  Promise.resolve()
    .then(() => adapter.getState(LESSON_META))
    .then(result => { if (result) applyState(result); })
    .catch(reportError);
}

// Components: each placeholder is filled by the function its folder's client.js registered.
document.querySelectorAll('[data-component]').forEach(slot => {
  const {name, props} = L.components[Number(slot.dataset.component)];
  try { slot.replaceChildren(window.LogitsComponents[name](structuredClone(props), {h, emit, timeline})); }
  catch (error) { reportError(error); slot.textContent = `Component "${name}" failed to load.`; }
});
})();
