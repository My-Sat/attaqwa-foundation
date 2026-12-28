const mongoose = require('mongoose');

const archivedLessonSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  sourceLessonId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfflineLesson', required: true },
  revision: { type: Number, required: true, min: 1 },
  classSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSession', required: true },
  startsAt: { type: Date, required: true },
  archivedAt: { type: Date, required: true },
  archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  replacedByLessonId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfflineLesson', required: true },
  replacedByRevision: { type: Number, required: true, min: 2 },
  original: { type: mongoose.Schema.Types.Mixed, required: true },
});

archivedLessonSchema.index({ classSessionId: 1, startsAt: -1, archivedAt: -1 });
archivedLessonSchema.index({ sourceLessonId: 1, revision: 1 }, { unique: true });

module.exports = mongoose.model('OfflineLessonArchive', archivedLessonSchema);
