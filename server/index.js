import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

import authRouter from './routes/auth.js';
import chatRouter from './routes/chat.js';
import { startScheduler } from './services/scheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = parseInt(process.env.PORT || '4000', 10);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    time: new Date().toISOString(),
    openai: !!process.env.OPENAI_API_KEY,
    sendgrid: !!process.env.SENDGRID_API_KEY,
    reminderDays: process.env.REMINDER_DAYS || '30',
    reminderMinutes: process.env.REMINDER_MINUTES || '0',
  });
});

app.use('/api/auth', authRouter);
app.use('/api/chat', chatRouter);

// Optional: serve built client when NODE_ENV=production
const clientDist = path.resolve(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

startScheduler();

app.listen(PORT, () => {
  console.log(`[server] listening on http://localhost:${PORT}`);
  console.log(`[server] OpenAI: ${process.env.OPENAI_API_KEY ? 'configured' : 'NOT configured (using fallback templates)'}`);
  console.log(`[server] SendGrid: ${process.env.SENDGRID_API_KEY ? 'configured' : 'NOT configured (simulated send)'}`);
});
