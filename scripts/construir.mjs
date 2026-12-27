// Arma la página web en apps/web/dist.
import { copyFileSync } from 'node:fs';
import { build } from 'vite';

copyFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'apps/web/public/zxing.wasm');
await build({ root: 'apps/web', configFile: 'apps/web/vite.config.ts' });
