// Masaüstü (Electron) paketi için sunucuyu tek bir CommonJS dosyasına paketler.
// server.ts içindeki `import.meta.url` ifadesi CJS çıktısında bulunmadığı için
// esbuild `define` ile dosya yoluna çevrilir. Böylece __dirname dist/ klasörünü
// doğru bulur ve `require()` ile asar arşivi içinden de yüklenebilir.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

await build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  outfile: path.join(rootDir, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // express, dotenv, supabase gibi bağımlılıklar node_modules'tan çözülsün.
  packages: 'external',
  define: {
    'import.meta.url': '__ewattServerFileUrl',
  },
  banner: {
    js: "const __ewattServerFileUrl = require('node:url').pathToFileURL(__filename).href;",
  },
  legalComments: 'none',
  logLevel: 'info',
});

console.log('server.cjs hazır.');
