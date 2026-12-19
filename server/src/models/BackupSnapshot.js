import mongoose from 'mongoose';

const backupSnapshotSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      index: true,
      trim: true,
      lowercase: true,
    },
    userName: {
      type: String,
      default: '',
      trim: true,
    },
    appType: {
      type: String,
      enum: ['weekly', 'daily'],
      default: 'weekly',
      index: true,
      trim: true,
      lowercase: true,
    },
    appVersion: {
      type: String,
      default: '1.0.0',
    },
    schemaVersion: {
      type: Number,
      default: 1,
    },
    clientTimestamp: {
      type: String,
      required: true,
    },
    note: {
      type: String,
      default: '',
    },
    stats: {
      borrowerCount: { type: Number, default: 0 },
      activeLoanCount: { type: Number, default: 0 },
      totalLoanCount: { type: Number, default: 0 },
      transactionCount: { type: Number, default: 0 },
      totalOutstanding: { type: Number, default: 0 },
    },
    data: {
      settings: { type: mongoose.Schema.Types.Mixed, default: {} },
      categories: { type: [mongoose.Schema.Types.Mixed], default: [] },
      borrowers: { type: [mongoose.Schema.Types.Mixed], default: [] },
      loans: { type: [mongoose.Schema.Types.Mixed], default: [] },
      transactions: { type: [mongoose.Schema.Types.Mixed], default: [] },
      trashItems: { type: [mongoose.Schema.Types.Mixed], default: [] },
      auditLogs: { type: [mongoose.Schema.Types.Mixed], default: [] },
    },
  },
  {
    timestamps: true,
  }
);

backupSnapshotSchema.index({ email: 1, createdAt: -1 });
backupSnapshotSchema.index({ email: 1, appType: 1, createdAt: -1 });

export const BackupSnapshot =
  mongoose.models.BackupSnapshot ||
  mongoose.model('BackupSnapshot', backupSnapshotSchema);
