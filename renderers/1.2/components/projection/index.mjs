import {vector} from '../../attrs.mjs';

export default {
  summary: 'Project b onto the line of a. Drag either tip or type values; shows the right angle.',
  example: '::projection{a="3 1" b="2 3"}',
  attrs: {a: vector({max: 2}), b: vector({max: 2})},
  props({a, b}) {
    if (a.length !== 2 || b.length !== 2) throw new Error('a and b must each have 2 numbers');
    return {a, b};
  }
};
