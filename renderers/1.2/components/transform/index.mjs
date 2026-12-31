import {matrix, vector} from '../../attrs.mjs';

export default {
  summary: 'Editable 2x2 matrix warping the plane, with det, rank and "apply A inverse". Optional vector v.',
  example: '::transform{a="2 1; 1 1"}',
  attrs: {a: matrix({max: 2}), v: vector({max: 2, default: []})},
  props({a, v}) {
    if (a.length !== 2 || a[0].length !== 2) throw new Error('a must be 2x2');
    if (v.length && v.length !== 2) throw new Error('v must have 2 numbers');
    return {a, v};
  }
};
