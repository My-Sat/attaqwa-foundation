const mongoose = require('mongoose');
const { Schema } = mongoose;

const classSessionSchema = new Schema({
  title: {
    type: String,
    required: true,
  },
  price: {
    type: Number,
    required: true,
    min: 0,
    default: 0,
  },
  accessDurationDays: {
    type: Number,
    required: true,
    min: 1,
    max: 3650,
    default: 30,
  },
  registrationAlertAdminId: {
    type: Schema.Types.ObjectId,
    ref: 'Admin',
    default: null,
  },
  instructorIds: [{ type: Schema.Types.ObjectId, ref: 'Admin' }],
  archivedAt: { type: Date, default: null },
  archivedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
  schedule: {
    startDate: {
      type: Date,
      default: null,
    },
    startTime: {
      type: String,
      default: '18:00',
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    durationMinutes: {
      type: Number,
      default: 60,
      min: 15,
      max: 720,
      validate: { validator: Number.isInteger, message: 'Duration must be a whole number of minutes.' },
    },
    frequency: {
      type: String,
      enum: ['daily', 'weekly'],
      default: 'weekly',
    },
    weekDays: {
      type: [Number],
      default: [1],
      validate: {
        validator: days => days.every(day => Number.isInteger(day) && day >= 0 && day <= 6),
        message: 'Weekdays must be between 0 and 6.',
      },
    },
    dayTimes: [{
      day: { type: Number, required: true, min: 0, max: 6 },
      time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    }],
  },
}, {
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Virtual for the category URL
classSessionSchema.virtual('url').get(function () {
  return `/class_session/${this._id}`;
});

// Virtual to populate users
classSessionSchema.virtual('users', {
  ref: 'Registration',
  localField: '_id',
  foreignField: 'classSessionId',
});

module.exports = mongoose.model('ClassSession', classSessionSchema);
