import { AppLanguage } from '../types/domain';

export const PDF_REMINDER_INTERVAL_DAYS = 7;
const PDF_REMINDER_HOUR = 19;
const PDF_REMINDER_MINUTE = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function toLocalEveningSlot(base: Date, addDays: number): Date {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + addDays,
    PDF_REMINDER_HOUR,
    PDF_REMINDER_MINUTE,
    0,
    0
  );
}

export function computeDaysSincePdf(
  lastAllTimePdfAt: string | null,
  atDate: Date = new Date()
): number | null {
  if (!lastAllTimePdfAt) return null;
  const lastDt = new Date(lastAllTimePdfAt);
  if (Number.isNaN(lastDt.getTime())) return null;

  const lastMidnight = new Date(
    lastDt.getFullYear(),
    lastDt.getMonth(),
    lastDt.getDate()
  ).getTime();
  const targetMidnight = new Date(
    atDate.getFullYear(),
    atDate.getMonth(),
    atDate.getDate()
  ).getTime();

  return Math.max(0, Math.round((targetMidnight - lastMidnight) / DAY_MS));
}

export function computePdfReminderContent(
  language: AppLanguage,
  lastAllTimePdfAt: string | null,
  triggerDate: Date = new Date()
): { title: string; body: string } {
  const days = computeDaysSincePdf(lastAllTimePdfAt, triggerDate);

  if (language === 'ta') {
    const title = 'அனைத்து கால PDF காப்பு தேவை';
    if (days === null) {
      return {
        title,
        body: 'நீங்கள் இன்னும் அனைத்து கால PDF காப்பைப் பதிவிறக்கவில்லை. கைவசம் நகலைச் சேமிக்க தட்டவும்.',
      };
    }
    if (days === 0) {
      return {
        title,
        body: 'உங்கள் அனைத்து கால PDF அறிக்கையைப் பதிவிறக்கி கைவசம் பாதுகாப்பாக சேமிக்கவும்.',
      };
    }
    return {
      title,
      body: `கடைசி அனைத்து கால PDF காப்பு எடுத்து ${days} நாட்களாகிறது. புதிய நகலைப் பதிவிறக்க தட்டவும்.`,
    };
  }

  const title = 'All-Time PDF Backup Due';
  if (days === null) {
    return {
      title,
      body: "You haven't downloaded an All-Time PDF backup yet. Tap to save a personal copy.",
    };
  }
  if (days === 0) {
    return {
      title,
      body: 'Download your All-Time PDF report and keep a personal copy safely.',
    };
  }
  return {
    title,
    body: `It's been ${days} ${days === 1 ? 'day' : 'days'} since your last All-Time PDF backup. Tap to save a fresh copy.`,
  };
}

/**
 * Compute upcoming future reminder timestamps (19:30 local) so Option C
 * shows the exact day count on every scheduled Android notification.
 */
export function computeNextPdfReminderDates(
  lastAllTimePdfAt: string | null,
  now: Date = new Date()
): Date[] {
  const minFutureMs = now.getTime() + 60 * 1000;
  const results: Date[] = [];

  if (lastAllTimePdfAt) {
    const lastDt = new Date(lastAllTimePdfAt);
    if (!Number.isNaN(lastDt.getTime())) {
      for (const offsetDays of [7, 14, 21, 30]) {
        const candidate = toLocalEveningSlot(lastDt, offsetDays);
        if (candidate.getTime() > minFutureMs) {
          results.push(candidate);
        }
      }
      if (results.length > 0) {
        return results;
      }
      // Overdue (> 30 days since last PDF): schedule next evening slot + weekly follow-ups
      const todaySlot = toLocalEveningSlot(now, 0);
      const firstOffset = todaySlot.getTime() > minFutureMs ? 0 : 1;
      return [
        toLocalEveningSlot(now, firstOffset),
        toLocalEveningSlot(now, firstOffset + 7),
        toLocalEveningSlot(now, firstOffset + 14),
        toLocalEveningSlot(now, firstOffset + 21),
      ];
    }
  }

  // Never downloaded yet: remind in 3 days, then weekly
  return [3, 7, 14, 21]
    .map((d) => toLocalEveningSlot(now, d))
    .filter((dt) => dt.getTime() > minFutureMs);
}
