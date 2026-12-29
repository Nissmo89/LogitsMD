import {vector} from '../../attrs.mjs';

export default {
  summary: 'Dot product, one pair of components at a time.',
  example: '::dot{a="1 2 3" b="4 -1 2"}',
  attrs: {a: vector(), b: vector()},
  props({a, b}) {
    if (a.length !== b.length) throw new Error(`lengths ${a.length} and ${b.length} differ`);
    return {a, b};
  }
};
