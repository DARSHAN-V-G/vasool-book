import mongoose from 'mongoose';

const syncRecordSchema = new mongoose.Schema(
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
    entityType: {
      type: String,
      enum: ['CATEGORY', 'BORROWER', 'LOAN', 'TRANSACTION'],
      required: true,
    },
    recordId: {
      type: String,
      required: true,
      trim: true,
    },
    action: {
      type: String,
      enum: ['UPSERT', 'DELETE'],
      required: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    serverSeq: {
      type: Number,
      required: true,
    },
    syncEpoch: {
      type: Number,
      required: true,
      default: 1,
    },
    sourceDeviceId: {
      type: String,
      default: '',
      trim: true,
    },
    sourceDeviceName: {
      type: String,
      default: '',
      trim: true,
    },
    clientUpdatedAt: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

syncRecordSchema.index(
  { email: 1, appType: 1, entityType: 1, recordId: 1 },
  { unique: true }
);
syncRecordSchema.index({ email: 1, appType: 1, syncEpoch: 1, serverSeq: 1 });

export const SyncRecord =
  mongoose.models.SyncRecord || mongoose.model('SyncRecord', syncRecordSchema);
