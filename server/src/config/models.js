/**
 * Imports every Mongoose model (every file under modules/ ending in .model.js), for scripts that work on all
 * collections at once: index creation, database documentation, backups.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const modulesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules');

export async function loadModels() {
  const files = fs.readdirSync(modulesDir, { recursive: true }).filter((f) => String(f).endsWith('.model.js')).sort();
  for (const file of files) await import(pathToFileURL(path.join(modulesDir, file)).href);
  return files;
}
