#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import ts from 'typescript';

const ROOT = process.cwd();

// Load .env.local if present
const envFile = path.join(ROOT, '.env.local');
if (fs.existsSync(envFile)) {
  for (const rawLine of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

const require = Module.createRequire(import.meta.url);

// Resolve '@/...' path aliases and transpile .ts modules on the fly
const origResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith('@/')) {
    const mapped = path.join(ROOT, 'src', request.slice(2));
    return origResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return origResolveFilename.call(this, request, parent, isMain, options);
};

require.extensions['.ts'] = function (mod, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      resolveJsonModule: true,
      skipLibCheck: true,
    },
  });
  return mod._compile(transpiled.outputText, filename);
};

async function main() {
  const recreate = process.argv.includes('--recreate');
  const connectDB = require('@/lib/db').default;
  const { checkElasticsearchHealth } = require('@/lib/elasticsearch');
  const { reindexAllToElasticsearch } = require('@/lib/search-sync');
  const mongoose = require('mongoose');

  console.log('Connecting to MongoDB...');
  await connectDB();

  console.log(`Reindexing all collections into Elasticsearch (recreate=${recreate})...`);
  const results = await reindexAllToElasticsearch({ recreate });
  const health = await checkElasticsearchHealth();

  console.log('Elasticsearch cluster status:', health.status, '| node:', health.node);
  console.table(results);

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error('Reindex failed:', err);
  process.exit(1);
});
