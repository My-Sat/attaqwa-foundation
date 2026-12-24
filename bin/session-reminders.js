require('dotenv').config();
const mongoose = require('mongoose');
const { processSessionStartReminders, startSessionReminderWorker } = require('../services/sessionStartReminder');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);
  if (process.argv.includes('--once')) {
    try {
      const result = await processSessionStartReminders();
      console.log('Session reminders:', result);
      if (result.errors) process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
    return;
  }
  const worker = startSessionReminderWorker();
  const stop = async () => {
    await worker.stop();
    await mongoose.disconnect();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  console.log(`Session reminder worker started. Timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`);
}

main().catch(async () => {
  console.error('Session reminder worker failed. Check database connection and configuration.');
  process.exitCode = 1;
  await mongoose.disconnect();
});
