/**
 * prepare-assets.mjs
 *
 * Copies the self-hosted browser runtime assets needed for the public
 * ONNX Runtime Web deployment into frontend/public/:
 *   - ../models/yolo26n.onnx        -> public/models/yolo26n.onnx
 *   - node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{wasm,mjs} -> public/ort/
 *
 * GitHub Pages serves these directly over HTTPS with zero external CDN dependency
 * and zero duplication inside Git (public/models and public/ort are gitignored).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');

const modelSrc = path.join(repoRoot, 'models', 'yolo26n.onnx');
const modelDstDir = path.join(frontendDir, 'public', 'models');
const modelDst = path.join(modelDstDir, 'yolo26n.onnx');

const ortDistDir = path.join(frontendDir, 'node_modules', 'onnxruntime-web', 'dist');
const ortDstDir = path.join(frontendDir, 'public', 'ort');

const isCloudflare = (process.env.DEPLOY_TARGET || '').toLowerCase() === 'cloudflare';
const ortFiles = isCloudflare
  ? [
      // Cloudflare Pages enforces a 25 MiB max per static asset.
      // ort-wasm-simd-threaded.jsep.wasm is ~28.15 MB, so skip it on Cloudflare Pages.
      'ort-wasm-simd-threaded.wasm',
      'ort-wasm-simd-threaded.mjs',
    ]
  : [
      'ort-wasm-simd-threaded.wasm',
      'ort-wasm-simd-threaded.mjs',
      'ort-wasm-simd-threaded.jsep.wasm',
      'ort-wasm-simd-threaded.jsep.mjs',
    ];

fs.mkdirSync(modelDstDir, { recursive: true });
fs.mkdirSync(ortDstDir, { recursive: true });

if (!fs.existsSync(modelSrc)) {
  throw new Error(`Missing model file: ${modelSrc} (ensure Git LFS pulled models/yolo26n.onnx)`);
}
const modelStat = fs.statSync(modelSrc);
if (modelStat.size < 1024 * 1024) {
  throw new Error(
    `Model file ${modelSrc} is only ${modelStat.size} bytes — looks like an un-pulled Git LFS pointer.`
  );
}
fs.copyFileSync(modelSrc, modelDst);
console.log(`Copied yolo26n.onnx (${(modelStat.size / 1024 / 1024).toFixed(2)} MB) -> public/models/`);

// Clean stale JSEP files when building for Cloudflare Pages
if (isCloudflare) {
  for (const stale of ['ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.jsep.mjs']) {
    const p = path.join(ortDstDir, stale);
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
    }
  }
}

for (const file of ortFiles) {
  const src = path.join(ortDistDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(ortDstDir, file));
    const sz = fs.statSync(src).size / 1024 / 1024;
    console.log(`Copied ${file} (${sz.toFixed(2)} MB) -> public/ort/`);
  }
}
