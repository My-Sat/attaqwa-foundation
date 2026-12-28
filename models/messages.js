const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const messageSchema = new Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: function () { return !this.adminId; },
  },
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    required: function () { return !this.userId; },
  },
  question: {
    type: String,
    required: true,
  },
  answer: {
    type: String,
    required: true,
  },
  kind: {
    type: String,
    enum: ['qa', 'session', 'community'],
    default: 'qa',
  },
  linkType: {
    type: String,
    enum: ['inbox', 'community-comment', 'offline-lesson'],
    default: 'inbox',
  },
  linkPostId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Post',
    default: null,
  },
  linkCommentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PostComment',
    default: null,
  },
  linkSessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ClassSession',
    default: null,
  },
  isRead: {
    type: Boolean,
    default: false, // By default, a new message is unread
  },
}, { timestamps: true });

messageSchema.index({ userId: 1, createdAt: -1 });
messageSchema.index({ adminId: 1, createdAt: -1 });

module.exports = mongoose.model('Message', messageSchema);
