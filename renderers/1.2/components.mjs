// Finds every folder in components/. Adding a component needs no edit here or anywhere else.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const componentsDir = path.join(import.meta.dirname, 'components');
export const components = new Map();

const names = fs.readdirSync(componentsDir, {withFileTypes: true}).filter(d => d.isDirectory()).map(d => d.name).sort();
for (const name of names) {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || name === 'readout' || name === 'animate') throw new Error(`bad component folder name: ${name}`);
  const {default: component} = await import(pathToFileURL(path.join(componentsDir, name, 'index.mjs')));
  components.set(name, component);
}
