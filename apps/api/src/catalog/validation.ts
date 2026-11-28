import { BadRequestException } from '@nestjs/common';

export type Fields = Record<string, unknown>;

export function bodyFields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestException('Expected an object');
  }
  return value as Fields;
}

export function textField(value: unknown, field: string, maxLength = 128): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength || value.includes('\0')) {
    throw new BadRequestException(`Invalid ${field}`);
  }
  return value.trim();
}

export function optionalText(value: unknown, field: string, maxLength?: number): string | undefined {
  return value == null ? undefined : textField(value, field, maxLength);
}

export function enumField<T extends string>(value: unknown, field: string, options: readonly T[]): T {
  const text = typeof value === 'string' ? options.find(option => option === value) : undefined;
  if (!text) throw new BadRequestException(`Invalid ${field}`);
  return text;
}

export function coordinates(value: unknown, field: string, bound: number): number | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > bound) {
    throw new BadRequestException(`Invalid ${field}`);
  }
  return value;
}

export function pagination(query: Fields) {
  const page = positiveInteger(query.page, 'page', 1, 1_000_000);
  const limit = positiveInteger(query.limit, 'limit', 25, 100);
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

function positiveInteger(value: unknown, field: string, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
    throw new BadRequestException(`Invalid ${field}`);
  }
  return Number(value);
}

export function catalogDate(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    throw new BadRequestException('Expected date in YYYY-MM-DD format');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || dateKey(date) !== value) {
    throw new BadRequestException('Invalid calendar date');
  }
  return date;
}

export function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function localDateKey(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone,
  }).formatToParts(now);
  const { year, month, day } = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${year}-${month}-${day}`;
}
