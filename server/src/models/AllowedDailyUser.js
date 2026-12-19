import mongoose from 'mongoose';

const allowedDailyUserSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      lowercase: true,
    },
    note: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

export const AllowedDailyUser =
  mongoose.models.AllowedDailyUser ||
  mongoose.model('AllowedDailyUser', allowedDailyUserSchema);
