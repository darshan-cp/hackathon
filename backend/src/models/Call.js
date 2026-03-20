const mongoose = require('mongoose');

const CALL_STATUSES = ['uploaded', 'processing', 'completed', 'failed'];

const callSchema = new mongoose.Schema(
  {
    fileUrl: {
      type: String,
      required: true,
      trim: true,
    },
    /** Client-provided filename (for display when agent/customer names are unknown). */
    originalFilename: {
      type: String,
      default: '',
      trim: true,
      maxlength: 255,
    },
    mimeType: {
      type: String,
      trim: true,
      default: '',
    },
    duration: {
      type: Number,
      default: null,
      min: 0,
    },
    transcript: {
      type: String,
      default: '',
      trim: true,
    },
    agentName: {
      type: String,
      default: '',
      trim: true,
    },
    customerName: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: CALL_STATUSES,
      default: 'uploaded',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

callSchema.index({ createdAt: -1 });

const Call = mongoose.models.Call || mongoose.model('Call', callSchema);

module.exports = { Call, CALL_STATUSES };
