const mongoose = require('mongoose');

const progressSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  materialId: { type: mongoose.Schema.Types.ObjectId, required: true },
  startedAt: { type: Date, default: Date.now },
  lastOpenedAt: { type: Date, default: Date.now },
  positionSeconds: { type: Number, default: 0, min: 0 },
  completedAt: { type: Date, default: null },
}, { timestamps: true });

progressSchema.index({ userId: 1, materialId: 1 }, { unique: true });

module.exports = mongoose.model('OfflineMaterialProgress', progressSchema);
