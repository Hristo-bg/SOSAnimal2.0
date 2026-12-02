import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@sos/shared';
import { backoffMs, createDraftQueue, type Draft } from '../src/drafts';

function setup() {
  let stored: Draft[] = [];
  let time = 1000;
  const deps = {
    read: async () => structuredClone(stored),
    write: async (d: Draft[]) => void (stored = structuredClone(d)),
    scan: vi.fn(async (uri: string) => `scan-${uri}`),
    submit: vi.fn(async (_body: unknown, _key: string) => {}),
    removePhoto: vi.fn(),
    now: () => time
  };
  const draft: Draft = { id: 'key-1', photos: [{ uri: 'a' }], form: { condition: 'wounded', lat: 42, lng: 23, oblast: 'BG-22' }, attempts: 0, nextAttemptAt: 0 };
  return { deps, draft, queue: createDraftQueue(deps), advance: (ms: number) => (time += ms), stored: () => stored };
}

describe('offline draft queue', () => {
  it('keeps the draft while offline, backs off, then sends with the same key without rescanning', async () => {
    const s = setup();
    s.deps.submit.mockRejectedValueOnce(new ApiError(0, 'network'));
    await s.queue.add(s.draft);
    await s.queue.flush();
    expect(s.stored()[0]).toMatchObject({ attempts: 1, nextAttemptAt: 1000 + backoffMs(1) });
    await s.queue.flush(); // too early
    expect(s.deps.submit).toHaveBeenCalledTimes(1);
    s.advance(backoffMs(1));
    await s.queue.flush();
    expect(s.stored()).toEqual([]);
    expect(s.deps.scan).toHaveBeenCalledTimes(1);
    expect(s.deps.submit.mock.calls.map((c) => c[1])).toEqual(['key-1', 'key-1']);
    expect(s.deps.removePhoto).toHaveBeenCalledWith('a');
  });

  it('stops retrying a permanent refusal until the user acts', async () => {
    const s = setup();
    s.deps.submit.mockRejectedValueOnce(new ApiError(409, 'duplicate_signal'));
    await s.queue.add(s.draft);
    await s.queue.flush();
    await s.queue.flush(true);
    expect(s.deps.submit).toHaveBeenCalledTimes(1);
    expect(s.stored()[0]!.error).toBe('duplicate_signal');
    await s.queue.retry('key-1', { confirmDuplicate: true });
    await s.queue.flush(true);
    expect(s.deps.submit.mock.calls[1]![0]).toMatchObject({ confirmDuplicate: true, scanIds: ['scan-a'] });
    expect(s.stored()).toEqual([]);
  });

  it('waits, rather than giving up, when new rules must be accepted first', async () => {
    const s = setup();
    s.deps.submit.mockRejectedValueOnce(new ApiError(403, 'policy_required'));
    await s.queue.add(s.draft);
    await s.queue.flush();
    expect(s.stored()[0]!.error).toBeUndefined();
    await s.queue.flush(true);
    expect(s.stored()).toEqual([]);
  });

  it('does not lose a draft added during a flush, and never sends one twice', async () => {
    const s = setup();
    let release!: () => void;
    s.deps.submit.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    await s.queue.add(s.draft);
    const first = s.queue.flush();
    const second = s.queue.flush();
    await new Promise((r) => setTimeout(r, 5));
    await s.queue.add({ ...s.draft, id: 'key-2', photos: [{ uri: 'b' }] });
    release();
    await Promise.all([first, second]);
    expect(s.stored()).toEqual([]);
    expect(s.deps.submit.mock.calls.map((c) => c[1])).toEqual(['key-1', 'key-2']);
  });
});
