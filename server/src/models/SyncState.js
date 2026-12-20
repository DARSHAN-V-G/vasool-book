import mongoose from 'mongoose';

const syncStateSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    appType: {
      type: String,
      enum: ['weekly', 'daily'],
      default: 'daily',
      trim: true,
      lowercase: true,
    },
    lastSeq: {
      type: Number,
      default: 0,
    },
    syncEpoch: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
  }
);

syncStateSchema.index({ email: 1, appType: 1 }, { unique: true });

export const SyncState =
  mongoose.models.SyncState || mongoose.model('SyncState', syncStateSchema);

const syncMutationReceiptSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
  },
  appType: {
    type: String,
    enum: ['weekly', 'daily'],
    default: 'daily',
    trim: true,
    lowercase: true,
  },
  mutationId: {
    type: String,
    required: true,
    trim: true,
  },
  serverSeq: {
    type: Number,
    required: true,
  },
  syncEpoch: {
    type: Number,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 60 * 60 * 24 * 30,
  },
});

syncMutationReceiptSchema.index(
  { email: 1, appType: 1, mutationId: 1 },
  { unique: true }
);

export const SyncMutationReceipt =
  mongoose.models.SyncMutationReceipt ||
  mongoose.model('SyncMutationReceipt', syncMutationReceiptSchema);
