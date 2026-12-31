import {number, int} from '../../attrs.mjs';

export default {
  summary: 'Repeated random polls, animated: each result drops onto a dot plot. Slider changes the sample size.',
  example: '::poll{p="0.5" n="25" polls="30" seed="4"}',
  attrs: {
    p: number({default: 0.5}),
    n: int({min: 5, max: 200, default: 25}),
    polls: int({min: 1, max: 200, default: 30}),
    seed: int({min: 0, max: 1000000, default: 1})
  },
  props(values) {
    if (!(values.p >= 0 && values.p <= 1)) throw new Error('p must be from 0 to 1');
    return values;
  }
};
