export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
export const validEmail = (value: string) => value.length <= 160 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value);
export const validPhone = (value: string) => /^(?:1)?[2-9][0-9]{2}[2-9][0-9]{6}$/.test(value);
export const validZip = (value: string) => /^[0-9]{5}(?:-[0-9]{4})?$/.test(value);
export type EstimateAttachment = { id: string; name: string; contentType: string; size: number };
