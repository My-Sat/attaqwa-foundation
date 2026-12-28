require('dotenv').config();
const mongoose = require('mongoose');
const { processOfflineLessonNotifications, startOfflineLessonNotificationWorker } = require('../services/offlineLessonNotifications');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);
  if (process.argv.includes('--once')) {
    try { await processOfflineLessonNotifications(); }
    finally { await mongoose.disconnect(); }
    return;
  }
  const worker = startOfflineLessonNotificationWorker();
  const stop = async () => {
    await worker.stop();
    await mongoose.disconnect();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  console.log('Offline lesson notification worker started.');
}

main().catch(async () => {
  console.error('Offline lesson notification worker failed. Check database connection and configuration.');
  process.exitCode = 1;
  await mongoose.disconnect();
});
