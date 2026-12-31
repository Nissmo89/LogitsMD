import {int} from '../../attrs.mjs';

export default {
  summary: 'Pairs 1..n as nested half circles (up to 100), animated. Click a half circle to see its pair.',
  example: '::pairs{n="9"}',
  attrs: {n: int({min: 2, max: 100, default: 9})},
  props: values => values
};
