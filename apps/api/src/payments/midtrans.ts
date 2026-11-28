import {
  BadGatewayException, BadRequestException, Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';

export type MidtransPayment = {
  orderId: string;
  transactionId: string;
  amount: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'REFUNDED' | 'REVIEW';
  qrUrl: string | null;
};

type Config = { origin: string; serverKey: string; signatureSecret: string };
type Fields = Record<string, unknown>;
const orderIdPattern = /^[A-Za-z0-9_-]{1,50}$/;
const transactionIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const responseLimit = 128 * 1024;

function config(): Config | undefined {
  const environment = process.env.MIDTRANS_ENV?.trim() || 'sandbox';
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  const signatureSecret = process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim();
  if ((environment !== 'sandbox' && environment !== 'production') || !serverKey || !signatureSecret) return;
  return {
    origin: environment === 'production' ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com',
    serverKey,
    signatureSecret,
  };
}

function unavailable() {
  return new ServiceUnavailableException('Payment gateway temporarily unavailable');
}

function invalidResponse() {
  return new BadGatewayException('Invalid payment gateway response');
}

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rupiah(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,15}(?:\.00)?$/.test(value)) return;
  const amount = Number(value);
  if (Number.isSafeInteger(amount)) return amount;
}

function transactionStatus(fields: Fields): MidtransPayment['status'] {
  switch (fields.transaction_status) {
    case 'pending':
      return 'PENDING';
    case 'settlement':
      return fields.status_code === '200' && (fields.fraud_status === undefined || fields.fraud_status === 'accept')
        ? 'PAID' : 'REVIEW';
    case 'expire':
    case 'cancel':
    case 'deny':
      return 'EXPIRED';
    case 'refund':
      return fields.status_code === '200' ? 'REFUNDED' : 'REVIEW';
    default:
      return 'REVIEW';
  }
}

function qrUrl(actions: unknown, transactionId: string, origin: string, fromStatus: boolean): string | null {
  if (actions === undefined && fromStatus && uuidPattern.test(transactionId)) {
    // The Core status endpoint may omit QRIS actions. The v2 QR endpoint uses Midtrans' transaction ID.
    return `${origin}/v2/qris/${transactionId}/qr-code`;
  }
  if (!Array.isArray(actions)) return null;
  for (const action of actions) {
    if (!isObject(action) || action.method !== 'GET' || typeof action.url !== 'string' || action.url.length > 512) continue;
    const url = URL.parse(action.url);
    if (!url || url.origin !== origin || url.username || url.password || url.search || url.hash) continue;
    if (action.name === 'generate-qr-code' && url.pathname === `/v2/qris/${transactionId}/qr-code`) return url.href;
    if (action.name === 'generate-qr-code-v2' && /^\/v4\/qris\/[A-Za-z0-9_-]{1,128}\/qr-code$/.test(url.pathname)) {
      return url.href;
    }
  }
  return null;
}

function parsePayment(fields: Fields, orderId: string, origin: string, fromStatus: boolean): MidtransPayment {
  const amount = rupiah(fields.gross_amount);
  const id = fields.transaction_id;
  if (fields.order_id !== orderId || fields.payment_type !== 'qris' || fields.currency !== 'IDR' ||
      !amount || typeof id !== 'string' || !transactionIdPattern.test(id) ||
      typeof fields.transaction_status !== 'string' || !/^[a-z_]{1,32}$/.test(fields.transaction_status)) {
    throw invalidResponse();
  }
  const status = transactionStatus(fields);
  return { orderId, transactionId: id, amount, status, qrUrl: status === 'PENDING' ? qrUrl(fields.actions, id, origin, fromStatus) : null };
}

async function readFields(response: Response): Promise<Fields> {
  if (Number(response.headers.get('content-length')) > responseLimit) {
    void response.body?.cancel().catch(() => {});
    throw invalidResponse();
  }
  const reader = response.body?.getReader();
  if (!reader) throw invalidResponse();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > responseLimit) throw invalidResponse();
      parts.push(value);
    }
    const fields: unknown = JSON.parse(Buffer.concat(parts, size).toString('utf8'));
    if (isObject(fields)) return fields;
    throw invalidResponse();
  } catch {
    void reader.cancel().catch(() => {});
    throw invalidResponse();
  } finally {
    reader.releaseLock();
  }
}

async function request(settings: Config, path: string, body?: Fields): Promise<{ code: number; fields: Fields }> {
  let response: Response;
  try {
    response = await fetch(settings.origin + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: 'Basic ' + Buffer.from(settings.serverKey + ':').toString('base64'),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw unavailable();
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    return { code: response.status, fields: {} };
  }
  const fields = await readFields(response);
  if (typeof fields.status_code !== 'string' || !/^\d{3}$/.test(fields.status_code)) throw invalidResponse();
  return { code: Number(fields.status_code), fields };
}

function requireConfig(): Config {
  const settings = config();
  if (!settings) throw unavailable();
  return settings;
}

function validateOrder(orderId: string): void {
  if (typeof orderId !== 'string' || !orderIdPattern.test(orderId)) throw new BadRequestException('Invalid payment order');
}

@Injectable()
export class MidtransService {
  enabled(): boolean {
    return Boolean(config());
  }

  async charge(orderId: string, amount: number): Promise<MidtransPayment> {
    validateOrder(orderId);
    if (!Number.isSafeInteger(amount) || amount < 1) throw new BadRequestException('Invalid payment amount');
    const settings = requireConfig();
    const charged = await request(settings, '/v2/charge', {
      payment_type: 'qris',
      transaction_details: { order_id: orderId, gross_amount: amount },
      qris: { acquirer: 'gopay' },
    }).catch(() => undefined);
    if (charged && [200, 201, 202].includes(charged.code)) {
      const result = parsePayment(charged.fields, orderId, settings.origin, false);
      if (result.amount !== amount) throw invalidResponse();
      if (result.status !== 'PENDING' || result.qrUrl) return result;
    } else if (charged && charged.code < 500 && ![406, 408, 409, 429].includes(charged.code)) {
      throw unavailable();
    }
    const recovered = await this.getStatus(orderId);
    if (!recovered) throw unavailable();
    if (recovered.amount !== amount) throw invalidResponse();
    return recovered;
  }

  async getStatus(orderId: string): Promise<MidtransPayment | null> {
    validateOrder(orderId);
    const settings = requireConfig();
    const { code, fields } = await request(settings, `/v2/${orderId}/status`);
    if (code === 404) return null;
    if (![200, 201, 202, 407].includes(code)) throw unavailable();
    return parsePayment(fields, orderId, settings.origin, true);
  }

  verifyNotification(body: unknown): { orderId: string; amount: number } {
    const settings = requireConfig();
    const invalid = new UnauthorizedException('Invalid payment notification');
    if (!isObject(body)) throw invalid;
    const { order_id: orderId, gross_amount: rawAmount, status_code: statusCode, signature_key: signature } = body;
    const amount = rupiah(rawAmount);
    if (typeof orderId !== 'string' || !orderIdPattern.test(orderId) || !amount ||
        typeof statusCode !== 'string' || !/^\d{3}$/.test(statusCode) ||
        typeof signature !== 'string' || !/^[\da-f]{128}$/i.test(signature)) throw invalid;
    const expected = createHash('sha512').update(`${orderId}${statusCode}${rawAmount}${settings.signatureSecret}`).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw invalid;
    return { orderId, amount };
  }
}
