import { AppLanguage } from '../types/domain';
import { en, TranslationKeys } from './en';
import { ta } from './ta';

export type { TranslationKeys };

const DICTIONARIES: Record<AppLanguage, TranslationKeys> = {
  en,
  ta,
};

export function getTranslations(language: AppLanguage): TranslationKeys {
  return DICTIONARIES[language] || en;
}

/**
 * Simple template interpolation for strings like "Week {elapsed} of {target}".
 */
export function tFormat(
  template: string,
  vars: Record<string, string | number>
): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replaceAll(`{${key}}`, String(value)),
    template
  );
}
