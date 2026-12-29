window.LogitsComponents ||= {};

// Pure DOM grid. Picking a cell of C marks its row in A and its column in B.
window.LogitsComponents.matmul = ({a, b, c, digits}, {h}) => {
  const fmt = v => v.toFixed(digits);
  const term = v => v < 0 ? `(${fmt(v)})` : fmt(v);
  const sum = h('p', {class: 'matmul-sum', 'aria-live': 'polite'});
  const matrix = (m, cls, label, cell) => h('figure', {class: `matmul-matrix ${cls}`},
    h('figcaption', {text: label}),
    h('div', {class: 'matmul-box', style: `grid-template-columns: repeat(${m[0].length}, 1fr)`},
      m.map((row, i) => row.map((v, j) => cell(v, i, j)))));
  const plain = (v, cls) => h('span', {class: cls, text: fmt(v)});
  const aCells = a.map(r => []), bCells = b.map(r => []), cCells = c.map(r => []);
  const edge = (i, count) => `matmul-cell${i === 0 ? ' first' : ''}${i === count - 1 ? ' last' : ''}`;
  const select = (i, j) => {
    aCells.forEach((r, x) => r.forEach(n => n.classList.toggle('on', x === i)));
    bCells.forEach(r => r.forEach((n, y) => n.classList.toggle('on', y === j)));
    cCells.forEach((r, x) => r.forEach((n, y) => n.setAttribute('aria-pressed', String(x === i && y === j))));
    sum.textContent = `C${i + 1}${j + 1} = ${a[i].map((v, k) => `${term(v)}×${term(b[k][j])}`).join(' + ')} = ${fmt(c[i][j])}`;
  };
  const shape = m => `${m.length}×${m[0].length}`;
  const node = h('div', {class: 'matmul'},
    h('div', {class: 'matmul-row'},
      matrix(a, 'matmul-a', `A (${shape(a)})`, (v, i, j) => (aCells[i][j] = plain(v, edge(j, a[0].length)))),
      h('span', {class: 'matmul-op', text: '×'}),
      matrix(b, 'matmul-b', `B (${shape(b)})`, (v, i, j) => (bCells[i][j] = plain(v, edge(i, b.length)))),
      h('span', {class: 'matmul-op', text: '='}),
      matrix(c, 'matmul-c', 'C = AB', (v, i, j) => (cCells[i][j] = h('button', {
        type: 'button', class: 'matmul-cell', text: fmt(v), 'aria-label': `C row ${i + 1} column ${j + 1}: ${fmt(v)}`,
        onclick: () => select(i, j)
      })))),
    sum);
  select(0, 0);
  return node;
};
