/**
 * prune-cf-assets.mjs
 *
 * Ensures no single file in frontend/dist/ exceeds Cloudflare Pages' 25 MiB
 * per-asset limit (specifically removing Vite's duplicated
 * ort-wasm-simd-threaded.jsep-*.wasm when DEPLOY_TARGET=cloudflare).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
const MAX_BYTES = 25 * 1024 * 1024;

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else {
      const sz = fs.statSync(full).size;
      if (sz > MAX_BYTES) {
        console.log(`Removing oversized asset for Cloudflare Pages (${(sz / 1024 / 1024).toFixed(2)} MB): ${path.relative(distDir, full)}`);
        fs.unlinkSync(full);
      }
    }
  }
}

walk(distDir);
