export const MOD = 'uvtt-v2-importer';

// Existing scenes and door behaviors keep the namespace they were imported with.
export const importFlags = (doc) => doc.flags?.[MOD] ?? doc.flags?.['uvtt-native'];
