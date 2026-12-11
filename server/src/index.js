import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import { createApp } from './app.js';
import { seedDatabase } from './db/seed.js';
import { startDrawEngine } from './services/drawEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = createApp();
const PORT = Number(process.env.PORT || 5000);

async function bootstrap() {
  await seedDatabase();
  startDrawEngine();
  app.listen(PORT, () => {
    console.log(`TambolaWinPro API running on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
