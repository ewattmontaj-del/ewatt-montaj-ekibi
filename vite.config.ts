import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

// Her build'de değişen benzersiz sürüm kimliği.
// Aynı kimlik hem paket içine (__APP_VERSION__) hem de version.json'a yazılır.
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// dist/version.json üretir: istemci açılışta bu dosyayı okuyup sürüm karşılaştırır.
function versionFilePlugin(): Plugin {
  return {
    name: 'ewatt-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({version: BUILD_ID}, null, 2),
      });
    },
  };
}

export default defineConfig(() => {
  // GitHub Pages proje sitesi alt yolda yayınlanır: /ewatt-montaj-ekibi/
  // GITHUB_PAGES=true (Actions'ta ayarlanır) iken bu base kullanılır.
  // Diğer ortamlarda (Vercel, Electron, yerel) kök "/" korunur.
  const base = process.env.GITHUB_PAGES === 'true' ? '/ewatt-montaj-ekibi/' : '/';

  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(BUILD_ID),
    },
    plugins: [react(), tailwindcss(), versionFilePlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
