window.LogitsComponents ||= {};

window.LogitsComponents.dot = ({a, b}, {h}) => {
  const show = v => v < 0 ? `(${v})` : String(v);
  let step = 0;
  const pairs = a.map((v, i) => h('span', {class: 'dot-pair', text: `${show(v)}×${show(b[i])}`}));
  const total = h('output', {class: 'dot-total', 'aria-live': 'polite'});
  const button = h('button', {type: 'button', class: 'btn btn-sm'});
  const draw = () => {
    pairs.forEach((n, i) => n.classList.toggle('on', i < step));
    total.textContent = `sum = ${+a.slice(0, step).reduce((s, v, i) => s + v * b[i], 0).toFixed(10)}`;
    button.textContent = step < a.length ? 'Next pair' : 'Start over';
  };
  button.addEventListener('click', () => { step = step < a.length ? step + 1 : 0; draw(); });
  draw();
  return h('div', {class: 'dot'}, h('div', {class: 'dot-pairs'}, pairs), total, button);
};
