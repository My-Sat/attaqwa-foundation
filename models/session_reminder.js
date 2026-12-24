const mongoose = require('mongoose');
const { Schema } = mongoose;

const sessionReminderSchema = new Schema({
  // Session + occurrence + account role/ID is the durable deduplication key.
  _id: { type: String, required: true },
  classSessionId: { type: Schema.Types.ObjectId, ref: 'ClassSession', required: true },
  startsAt: { type: Date, required: true },
  recipientRole: { type: String, enum: ['user', 'admin'], required: true },
  recipientId: { type: Schema.Types.ObjectId, required: true },
  messageId: { type: Schema.Types.ObjectId, required: true },
  inboxStatus: { type: String, enum: ['pending', 'sent', 'skipped'], default: 'pending' },
  inboxLeaseUntil: { type: Date, default: () => new Date(0) },
  inboxToken: String,
  inboxSentAt: Date,
  smsStatus: {
    type: String,
    enum: ['pending', 'sending', 'accepted', 'unknown', 'failed', 'skipped'],
    default: 'pending',
  },
  smsAttempts: { type: Number, default: 0 },
  smsNextAttemptAt: { type: Date, default: () => new Date(0) },
  smsClaimedAt: Date,
  smsAcceptedAt: Date,
  smsMessageId: String,
  smsError: String,
}, { timestamps: true });

sessionReminderSchema.index({ startsAt: 1, inboxStatus: 1, smsStatus: 1 });
sessionReminderSchema.index({ startsAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('SessionReminder', sessionReminderSchema);
