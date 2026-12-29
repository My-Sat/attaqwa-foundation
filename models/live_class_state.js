const mongoose = require('mongoose');
const { Schema } = mongoose;

const liveClassStateSchema = new Schema(
  {
    isLive: {
      type: Boolean,
      default: false,
    },
    activeSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassSession',
      default: null,
    },
    roomName: {
      type: String,
      default: '',
    },
    provider: {
      type: String,
      enum: ['jitsi', 'realtimekit'],
      default: 'jitsi',
    },
    meetingId: {
      type: String,
      default: '',
    },
    startClaimId: {
      type: String,
      default: '',
    },
    startingAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    startedByName: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('LiveClassState', liveClassStateSchema);
