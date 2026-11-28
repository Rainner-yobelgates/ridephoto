import { BadRequestException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { PhotographerStatus, UserRole } from '../generated/prisma/enums';

export class LoginDto {
  @ApiProperty({ type: String, format: 'email', maxLength: 254 })
  email!: string;

  @ApiProperty({ type: String, format: 'password', minLength: 1, maxLength: 128, writeOnly: true })
  password!: string;
}

const publicRoles = [UserRole.RIDER, UserRole.PHOTOGRAPHER] as const;

export class RegisterDto extends LoginDto {
  @ApiProperty({ type: String, format: 'password', minLength: 12, maxLength: 128, writeOnly: true })
  declare password: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 100 })
  displayName!: string;

  @ApiProperty({ enum: publicRoles })
  role!: typeof publicRoles[number];
}

const reviewStatuses = [PhotographerStatus.VERIFIED, PhotographerStatus.REJECTED] as const;

export class ReviewPhotographerDto {
  @ApiProperty({ enum: reviewStatuses })
  status!: typeof reviewStatuses[number];
}

class AccountDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, format: 'email' })
  email!: string;

  @ApiProperty({ type: String })
  displayName!: string;
}

class PhotographerStatusDto {
  @ApiProperty({ enum: PhotographerStatus })
  status!: PhotographerStatus;
}

export class AuthUserDto extends AccountDto {
  @ApiProperty({ enum: UserRole })
  role!: UserRole;

  @ApiProperty({ type: PhotographerStatusDto, nullable: true })
  photographer!: PhotographerStatusDto | null;
}

export class PhotographerItemDto extends PhotographerStatusDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: AccountDto })
  user!: AccountDto;
}

export class PhotographerPageDto {
  @ApiProperty({ type: [PhotographerItemDto] })
  items!: PhotographerItemDto[];

  @ApiProperty({ type: Number })
  page!: number;

  @ApiProperty({ type: Number })
  limit!: number;

  @ApiProperty({ type: Number })
  total!: number;
}

function record(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Expected a JSON object');
  }
  return body as Record<string, unknown>;
}

export function loginInput(body: unknown): LoginDto {
  const { email, password } = record(body);
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (normalizedEmail.length > 254 || !/^[^\s@\p{C}]+@[^\s@\p{C}]+\.[^\s@\p{C}]+$/u.test(normalizedEmail)) {
    throw new BadRequestException('Email must be a valid email address');
  }
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) {
    throw new BadRequestException('Password must contain 1–128 characters');
  }
  return { email: normalizedEmail, password };
}

export function newAccountInput(body: unknown): Omit<RegisterDto, 'role'> {
  const { displayName } = record(body);
  const credentials = loginInput(body);
  const normalizedName = typeof displayName === 'string' ? displayName.trim() : '';
  if (!normalizedName || normalizedName.length > 100 || /\p{Cc}/u.test(normalizedName)) {
    throw new BadRequestException('Display name must contain 1–100 characters');
  }
  if (credentials.password.length < 12) {
    throw new BadRequestException('Password must contain at least 12 characters');
  }
  return { ...credentials, displayName: normalizedName };
}

export function registerInput(body: unknown): RegisterDto {
  const { role } = record(body);
  if (role !== UserRole.RIDER && role !== UserRole.PHOTOGRAPHER) {
    throw new BadRequestException('Role must be RIDER or PHOTOGRAPHER');
  }
  return { ...newAccountInput(body), role };
}

export function reviewInput(body: unknown): ReviewPhotographerDto {
  const { status } = record(body);
  if (status !== PhotographerStatus.VERIFIED && status !== PhotographerStatus.REJECTED) {
    throw new BadRequestException('Status must be VERIFIED or REJECTED');
  }
  return { status };
}

export function paginationInput(page: unknown, limit: unknown) {
  return { page: pageNumber(page, 1, 1_000_000), limit: pageNumber(limit, 20, 100) };
}

function pageNumber(raw: unknown, fallback: number, max: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) {
    throw new BadRequestException(`Pagination value must be an integer between 1 and ${max}`);
  }
  return Number(raw);
}
