import { Platform } from 'react-native';

export function getAutoDeviceName(): string {
  try {
    const constants = (Platform.constants || {}) as Record<string, unknown>;
    if (Platform.OS === 'android') {
      const brandRaw =
        typeof constants.Brand === 'string'
          ? constants.Brand
          : typeof constants.Manufacturer === 'string'
            ? constants.Manufacturer
            : '';
      const modelRaw =
        typeof constants.Model === 'string' ? constants.Model : '';

      const brand = brandRaw.trim();
      const model = modelRaw.trim();

      if (brand && model) {
        const prettyBrand =
          brand.charAt(0).toUpperCase() + brand.slice(1).toLowerCase();
        if (model.toLowerCase().startsWith(brand.toLowerCase())) {
          return model;
        }
        return `${prettyBrand} ${model}`;
      }
      if (model) return model;
      if (brand) return brand.charAt(0).toUpperCase() + brand.slice(1);
      return 'Android Phone';
    }

    if (Platform.OS === 'ios') {
      const systemName =
        typeof constants.systemName === 'string' ? constants.systemName.trim() : '';
      return systemName ? `iPhone (${systemName})` : 'iPhone';
    }
  } catch {
    // Fallback below
  }
  return 'Mobile Device';
}
