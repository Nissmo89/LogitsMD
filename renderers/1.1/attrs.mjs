// Attribute types for components. Directive attributes arrive as strings.
// Every type turns a string into a value or throws; {default} makes it optional.
const type = (parse, options = {}) => ({parse, ...options});

const num = text => {
  const v = text.trim() === '' ? NaN : Number(text);
  if (!Number.isFinite(v)) throw new Error(`"${text}" is not a number`);
  return v;
};
const list = text => text.trim().split(/[\s,]+/).map(num);

export const string = options => type(s => s, options);
export const number = options => type(num, options);
export const int = ({min = -Infinity, max = Infinity, ...options} = {}) => type(s => {
  const v = num(s);
  if (!Number.isInteger(v) || v < min || v > max) throw new Error(`must be a whole number from ${min} to ${max}`);
  return v;
}, options);
export const vector = ({max = 8, ...options} = {}) => type(s => {
  const v = list(s);
  if (v.length > max) throw new Error(`at most ${max} numbers`);
  return v;
}, options);
export const matrix = ({max = 4, ...options} = {}) => type(s => {
  const rows = s.split(';').map(list);
  if (rows.length > max || rows.some(r => r.length > max || r.length !== rows[0].length))
    throw new Error(`must be a matrix of at most ${max}x${max}, rows split by ";"`);
  return rows;
}, options);

export function readAttrs(schema, given = {}) {
  for (const key of Object.keys(given))
    if (!(key in schema)) throw new Error(`unknown attribute "${key}" (allowed: ${Object.keys(schema).join(', ')})`);
  return Object.fromEntries(Object.entries(schema).map(([key, t]) => {
    if (given[key] == null) {
      if (t.default === undefined) throw new Error(`missing attribute "${key}"`);
      return [key, t.default];
    }
    try { return [key, t.parse(String(given[key]))]; }
    catch (e) { throw new Error(`${key}: ${e.message}`); }
  }));
}
