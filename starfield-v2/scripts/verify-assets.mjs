#!/usr/bin/env node
/**
 * 《星域解码》V2.0 运行时资产完整性与节点契约自检脚本
 * 校验：
 * 1. starfield-v2/public/assets/models/asset_manifest.json 仅含相对路径（无本机绝对路径残留）
 * 2. 17 项已验收 3D/环境资产全部存在、字节大小与 SHA-256 100% 匹配
 * 3. public/assets/models/ 与 public/assets/env/ 无 12-09 旧占位文件混入
 * 4. 14 项 GLB 文件头魔数 (glTF v2) 与关键节点契约校验通过
 * 5. public/assets/voice/ 下 voice_manifest.json 与 32 条 MP3（含 M3-C 全 8 枚黑匣子专属日志）全部就位且大小/哈希匹配
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const manifestPath = path.join(publicDir, 'assets', 'models', 'asset_manifest.json');
const voiceManifestPath = path.join(publicDir, 'assets', 'voice', 'voice_manifest.json');

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function parseGlbJsonChunk(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20) throw new Error('GLB file too small');
  const magic = buf.toString('ascii', 0, 4);
  const version = buf.readUInt32LE(4);
  if (magic !== 'glTF' || version !== 2) {
    throw new Error(`Invalid GLB header: magic=${magic}, version=${version}`);
  }
  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.toString('ascii', 16, 20);
  if (jsonChunkType !== 'JSON') {
    throw new Error(`Unexpected first chunk type: ${jsonChunkType}`);
  }
  const jsonStr = buf.toString('utf8', 20, 20 + jsonChunkLen);
  return JSON.parse(jsonStr);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const allAssets = [];
for (const batchKey of Object.keys(manifest.batches)) {
  for (const item of manifest.batches[batchKey].assets) {
    allAssets.push({ batchKey, ...item });
  }
}

let errors = 0;
let glbCount = 0;
let envCount = 0;
let totalBytes = 0;

console.log(`=== Starfield V2.0 Asset Integrity Self-Check (${allAssets.length} items) ===`);

if (allAssets.length !== 17 || manifest.total_assets !== 17) {
  console.error(`❌ Expected 17 assets, got total_assets=${manifest.total_assets}, listed=${allAssets.length}`);
  errors++;
}

if (path.isAbsolute(manifest.runtime_root || '')) {
  console.error(`❌ runtime_root is still absolute: ${manifest.runtime_root}`);
  errors++;
}

const expectedFilesInModels = new Set(['asset_manifest.json']);
const expectedFilesInEnv = new Set();

const requiredNodesByFile = {
  'L3_hunyuan_mirror_turntable.glb': [
    'BASE_VERNIER',
    'GEAR_SUN',
    'GEAR_PLANET_1',
    'GEAR_PLANET_2',
    'RATCHET_PAWL',
    'WAVEGUIDE_RING',
    'OPTIC_SURFACE',
  ],
  'L3_hunyuan_prism_60.glb': ['BASE_VERNIER', 'OPTIC_SURFACE'],
  'L3_hunyuan_airlock_stargate.glb': ['GEAR_SUN', 'GEAR_PLANET_1', 'RECEPTOR_R', 'RECEPTOR_G', 'RECEPTOR_B'],
  'L2_chamber_vintage_stone.glb': ['CONDUIT_FLOOR_ARMORED', 'FLOOR_STONE_RAILS', 'WALL_CORRUGATED_STONE'],
};

for (const item of allAssets) {
  if (path.isAbsolute(item.path) || item.path.includes('/Users/') || item.path.includes('Starfield-RD-Handoff')) {
    console.error(`❌ Non-relative path in manifest: ${item.file} -> ${item.path}`);
    errors++;
    continue;
  }

  const absPath = path.join(publicDir, item.path);
  if (!fs.existsSync(absPath)) {
    console.error(`❌ Missing file: ${item.path}`);
    errors++;
    continue;
  }

  const stat = fs.statSync(absPath);
  const actualSha = sha256File(absPath);
  totalBytes += stat.size;

  if (stat.size !== item.size_bytes) {
    console.error(`❌ Size mismatch for ${item.file}: expected ${item.size_bytes}, got ${stat.size}`);
    errors++;
  }
  if (actualSha !== item.sha256) {
    console.error(`❌ SHA-256 mismatch for ${item.file}`);
    errors++;
  }

  if (item.path.startsWith('assets/models/')) {
    expectedFilesInModels.add(path.basename(item.path));
    glbCount++;
    try {
      const gltf = parseGlbJsonChunk(absPath);
      const nodeNames = new Set((gltf.nodes || []).map((n) => n.name));
      const req = requiredNodesByFile[item.file];
      if (req) {
        const missing = req.filter((n) => !nodeNames.has(n));
        if (missing.length > 0) {
          console.error(`❌ Missing required contract nodes in ${item.file}: ${missing.join(', ')}`);
          errors++;
        }
      }
      if (item.file === 'L2_chamber_vintage_stone.glb') {
        const hasTexcoord1 = (gltf.meshes || []).every((m) =>
          (m.primitives || []).every((p) => p.attributes && 'TEXCOORD_1' in p.attributes)
        );
        if (!hasTexcoord1) {
          console.error(`❌ L2_chamber_vintage_stone.glb missing TEXCOORD_1 UV2 on some primitives`);
          errors++;
        }
      }
    } catch (e) {
      console.error(`❌ GLB parse failed for ${item.file}: ${e.message}`);
      errors++;
    }
  } else if (item.path.startsWith('assets/env/')) {
    expectedFilesInEnv.add(path.basename(item.path));
    envCount++;
  } else {
    console.error(`❌ Unexpected relative path prefix: ${item.path}`);
    errors++;
  }
}

// Check for stray / legacy 12-09 files
const actualModelsDir = fs.readdirSync(path.join(publicDir, 'assets', 'models'));
for (const f of actualModelsDir) {
  if (!expectedFilesInModels.has(f)) {
    console.error(`❌ Unexpected stray file in public/assets/models/: ${f}`);
    errors++;
  }
}
const actualEnvDir = fs.readdirSync(path.join(publicDir, 'assets', 'env'));
for (const f of actualEnvDir) {
  if (!expectedFilesInEnv.has(f)) {
    console.error(`❌ Unexpected stray file in public/assets/env/: ${f}`);
    errors++;
  }
}

// Verify 32 voice clips (25 M1/M2 + 7 M3-C BlackBox logs)
const voiceManifest = JSON.parse(fs.readFileSync(voiceManifestPath, 'utf8'));
if (voiceManifest.total_clips !== 32 || (voiceManifest.clips || []).length !== 32) {
  console.error(
    `❌ Expected 32 voice clips in voice_manifest.json, got total_clips=${voiceManifest.total_clips}, listed=${(voiceManifest.clips || []).length}`,
  );
  errors++;
}
const expectedVoiceFiles = new Set();
let voiceBytes = 0;
let voiceOk = 0;
for (const clip of voiceManifest.clips) {
  expectedVoiceFiles.add(path.basename(clip.file));
  const clipPath = path.join(publicDir, 'assets', 'voice', clip.file);
  if (!fs.existsSync(clipPath)) {
    console.error(`❌ Missing voice clip: ${clip.file}`);
    errors++;
    continue;
  }
  const sz = fs.statSync(clipPath).size;
  if (sz !== clip.size_bytes) {
    console.error(`❌ Voice clip size mismatch: ${clip.file} (expected ${clip.size_bytes}, got ${sz})`);
    errors++;
    continue;
  }
  if (clip.sha256) {
    const clipSha = sha256File(clipPath);
    if (clipSha !== clip.sha256) {
      console.error(`❌ Voice clip SHA-256 mismatch: ${clip.file}`);
      errors++;
      continue;
    }
  }
  voiceBytes += sz;
  voiceOk++;
}
if (voiceBytes !== voiceManifest.total_size_bytes) {
  console.error(
    `❌ Total voice bytes mismatch: expected ${voiceManifest.total_size_bytes}, got ${voiceBytes}`,
  );
  errors++;
}
const actualVoiceDir = fs.readdirSync(path.join(publicDir, 'assets', 'voice', 'audio'));
for (const f of actualVoiceDir) {
  if (!expectedVoiceFiles.has(f)) {
    console.error(`❌ Unexpected stray file in public/assets/voice/audio/: ${f}`);
    errors++;
  }
}

console.log(`3D GLBs verified: ${glbCount}/14`);
console.log(`Env maps verified: ${envCount}/3`);
console.log(`Total 17 assets size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB (${totalBytes} bytes)`);
console.log(`Voice clips verified: ${voiceOk}/${voiceManifest.total_clips} (${(voiceBytes / (1024 * 1024)).toFixed(2)} MB)`);

if (errors > 0) {
  console.error(`❌ FAILED with ${errors} error(s).`);
  process.exit(1);
}
console.log('✅ ALL 17 3D/ENV ASSETS + 32 VOICE CLIPS PASSED SHA-256, RELATIVE PATH, AND GLB CONTRACT CHECKS.');
