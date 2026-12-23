const mongoose = require('mongoose');

const scheduleGuardSchema = new mongoose.Schema({
  _id: { type: String },
  revision: { type: Number, default: 0 },
}, { versionKey: false });

module.exports = mongoose.model('SessionScheduleGuard', scheduleGuardSchema);
