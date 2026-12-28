const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  lessonId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfflineLesson', required: true },
  revision: { type: Number, default: 1, min: 1 },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  messageId: { type: mongoose.Schema.Types.ObjectId, required: true },
  inboxStatus: { type: String, enum: ['pending', 'sent', 'skipped'], default: 'pending' },
  smsStatus: { type: String, enum: ['pending', 'sending', 'accepted', 'unknown', 'failed', 'skipped'], default: 'pending' },
  smsAttempts: { type: Number, default: 0 },
  smsNextAttemptAt: { type: Date, default: () => new Date(0) },
  smsClaimedAt: Date,
  smsMessageId: String,
  smsError: String,
}, { timestamps: true });

notificationSchema.index({ inboxStatus: 1, smsStatus: 1, smsNextAttemptAt: 1 });

module.exports = mongoose.model('OfflineLessonNotification', notificationSchema);
