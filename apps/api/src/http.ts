import { BlockList, isIPv6 } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sha256 } from './crypto';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    public extra?: Record<string, unknown>
  ) {
    super(code);
  }
}

const privateRanges = new BlockList();
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['127.0.0.0', 8]] as const) privateRanges.addSubnet(net, bits);
privateRanges.addSubnet('fc00::', 7, 'ipv6');
privateRanges.addAddress('::1', 'ipv6');

/**
 * Trusts exactly `hops` forwarding entries, and only when the socket peer is on a private network.
 * A client that reaches the origin directly can therefore not choose its own IP.
 */
export const trustProxies = (hops: number) => (address: string, hop: number) => {
  if (hop >= hops) return false;
  if (hop > 0) return true;
  const ip = address.replace(/^::ffff:/, '');
  return privateRanges.check(ip, isIPv6(ip) ? 'ipv6' : 'ipv4');
};

// shortcut: fixed-window counters in memory, one API instance. Move to Redis before running several.
export function createLimiter() {
  const buckets = new Map<string, { count: number; reset: number }>();
  return function limit(key: string, max: number, windowMs = 60_000) {
    const now = Date.now();
    if (buckets.size > 20_000) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
    let bucket = buckets.get(key);
    if (!bucket || bucket.reset <= now) buckets.set(key, (bucket = { count: 0, reset: now + windowMs }));
    if (++bucket.count > max) throw new HttpError(429, 'rate_limited', { retryAfter: Math.ceil((bucket.reset - now) / 1000) });
  };
}

const POISON = new Set(['__proto__', 'constructor', 'prototype']);

export function stripPoisonKeys(value: unknown, depth = 0): unknown {
  if (depth > 20) throw new HttpError(400, 'validation');
  if (Array.isArray(value)) return value.map((v) => stripPoisonKeys(v, depth + 1));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => !POISON.has(k))
      .map(([k, v]) => [k, stripPoisonKeys(v, depth + 1)])
  );
}

/** Public, cacheable JSON with an ETag. Everything else stays `no-store`. */
export function cached(request: FastifyRequest, reply: FastifyReply, body: unknown, maxAge: number) {
  const etag = `"${sha256(JSON.stringify(body)).slice(0, 32)}"`;
  reply.header('cache-control', `public, max-age=${maxAge}`).header('etag', etag);
  if (request.headers['if-none-match']?.replace(/^W\//, '') === etag) return reply.code(304).send();
  return reply.send(body);
}

export const encodeCursor = (row: { createdAt: Date; id: string }) => Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString('base64url');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuidParam(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new HttpError(404, 'not_found');
  return value;
}

export function decodeCursor(cursor: string): { createdAt: string; id: string } {
  const [createdAt, id] = Buffer.from(cursor, 'base64url').toString().split('|');
  const time = Date.parse(createdAt ?? '');
  // Only the exact form encodeCursor produces may reach a SQL cast.
  if (Number.isNaN(time) || new Date(time).toISOString() !== createdAt || !id || !UUID.test(id)) throw new HttpError(400, 'validation');
  return { createdAt, id };
}
