// Publica en la cuenta de Cloudflare de quien lo corre. Lo usan el botón "Deploy to Cloudflare" y npm run instalar.
import { obligatorio, wrangler } from './wrangler.mjs';

const tablas = () => obligatorio(['d1', 'migrations', 'apply', 'DB', '--remote', '--force']), publicar = () => obligatorio(['deploy']);
// La primera vez la base se crea al publicar. Después, las tablas van antes que el código que las usa.
if (wrangler(['d1', 'info', 'DB'], { mudo: true }).bien) { tablas(); publicar(); } else { publicar(); tablas(); }
