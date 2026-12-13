import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('node_modules/sql.js/dist/sql-wasm.wasm');
const destDir = path.resolve('public');
const dest = path.join(destDir, 'sql-wasm.wasm');

if (fs.existsSync(src)) {
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(src, dest);
  console.log('Copied sql-wasm.wasm to public/sql-wasm.wasm');
}
