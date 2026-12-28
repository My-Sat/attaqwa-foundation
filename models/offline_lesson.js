const mongoose = require('mongoose');

const materialSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  kind: { type: String, enum: ['video', 'audio', 'pdf'], required: true },
  status: { type: String, enum: ['uploading', 'processing', 'ready', 'failed', 'deleting'], default: 'uploading' },
  storageId: { type: String, required: true },
  mimeType: { type: String, required: true },
  sizeBytes: { type: Number, required: true, min: 1 },
  durationSeconds: { type: Number, default: null },
  createdAt: { type: Date, default: Date.now },
});

const offlineLessonSchema = new mongoose.Schema({
  classSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSession', required: true },
  startsAt: { type: Date, required: true },
  revision: { type: Number, default: 1, min: 1 },
  status: { type: String, enum: ['draft', 'published'], default: 'draft' },
  mode: { type: String, enum: ['scheduled', 'replacement', 'correction'], default: null },
  availableAt: { type: Date, default: null },
  replacesLessonId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfflineLessonArchive', default: null },
  materials: { type: [materialSchema], default: [] },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  publishedAt: { type: Date, default: null },
  notificationQueueStartedAt: { type: Date, default: null },
  notificationsQueuedAt: { type: Date, default: null },
}, { timestamps: true });

offlineLessonSchema.index({ classSessionId: 1, startsAt: 1 }, { unique: true });
offlineLessonSchema.index({ status: 1, notificationsQueuedAt: 1, availableAt: 1 });

module.exports = mongoose.model('OfflineLesson', offlineLessonSchema);
