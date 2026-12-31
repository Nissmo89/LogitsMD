import {matrix, int} from '../../attrs.mjs';

export default {
  summary: 'Clickable A x B = C grid. Each matrix at most 4x4, rows split by ";".',
  example: '::matmul{a="1 2 0; 0 1 -1" b="2 0; 1 1; 0 2"}',
  attrs: {a: matrix(), b: matrix(), digits: int({min: 0, max: 4, default: 1})},
  props({a, b, digits}) {
    if (a[0].length !== b.length) throw new Error(`shapes ${a.length}x${a[0].length} and ${b.length}x${b[0].length} cannot be multiplied`);
    const c = a.map(row => b[0].map((_, j) => +row.reduce((s, v, k) => s + v * b[k][j], 0).toFixed(10)));
    return {a, b, c, digits};
  }
};
