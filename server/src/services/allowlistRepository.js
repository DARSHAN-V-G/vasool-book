import { AllowedDailyUser } from '../models/AllowedDailyUser.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAllowedEmail(raw) {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return EMAIL_REGEX.test(email) ? email : '';
}

export function parseEnvAllowedEmails(raw = process.env.DAILY_ALLOWED_EMAILS || '') {
  const set = new Set();
  for (const part of String(raw).split(',')) {
    const email = normalizeAllowedEmail(part);
    if (email) set.add(email);
  }
  return set;
}

/**
 * MongoDB-backed allowlist repository for Daily Vasool Book users.
 * Enforces fail-closed access unless an email exists in MongoDB or DAILY_ALLOWED_EMAILS.
 */
export function createMongoAllowlistRepository(extraEnvEmails = '') {
  const envAllowed = parseEnvAllowedEmails(extraEnvEmails);

  return {
    async isEmailAllowed(email) {
      const normalized = normalizeAllowedEmail(email);
      if (!normalized) return false;
      if (envAllowed.has(normalized)) return true;
      const found = await AllowedDailyUser.exists({ email: normalized });
      return Boolean(found);
    },

    async listAllowedEmails() {
      const docs = await AllowedDailyUser.find({})
        .sort({ email: 1 })
        .select('_id email note createdAt updatedAt')
        .lean();
      return docs;
    },

    async addAllowedEmail(email, note = '') {
      const normalized = normalizeAllowedEmail(email);
      if (!normalized) {
        throw new Error('Valid email is required.');
      }
      const cleanNote = typeof note === 'string' ? note.trim() : '';
      const doc = await AllowedDailyUser.findOneAndUpdate(
        { email: normalized },
        {
          $set: {
            email: normalized,
            ...(cleanNote ? { note: cleanNote } : {}),
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
        }
      ).lean();
      return doc;
    },

    async removeAllowedEmail(email) {
      const normalized = normalizeAllowedEmail(email);
      if (!normalized) return null;
      return AllowedDailyUser.findOneAndDelete({ email: normalized }).lean();
    },
  };
}
