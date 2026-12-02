// Offline-safe outbox. Every signal goes through it, online or not. No React Native imports, so it is unit tested.
import { ApiError, type CreateSignalInput } from '@sos/shared';

export interface Draft {
  /** Also the Idempotency-Key, so a resend after a lost response cannot create a second signal. */
  id: string;
  photos: { uri: string; scanId?: string }[];
  form: Omit<CreateSignalInput, 'scanIds'>;
  attempts: number;
  nextAttemptAt: number;
  /** Set when the server refused for good; no more automatic retries. */
  error?: string;
}

export interface DraftDeps {
  read: () => Promise<Draft[]>;
  write: (drafts: Draft[]) => Promise<void>;
  scan: (uri: string) => Promise<string>;
  /** Resolves to the new signal id when the server returns one. */
  submit: (body: CreateSignalInput, key: string) => Promise<string | void>;
  removePhoto: (uri: string) => void;
  now?: () => number;
}

export const backoffMs = (attempts: number) => Math.min(5000 * 2 ** (attempts - 1), 5 * 60_000);

// Offline, signed out, rate limited, server trouble, or new rules to accept: all of these pass by themselves or by user action.
const isTemporary = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 0 || error.status === 401 || error.status === 429 || error.status >= 500 || error.code === 'policy_required';

export function createDraftQueue(deps: DraftDeps) {
  const now = deps.now ?? Date.now;
  let chain: Promise<unknown> = Promise.resolve();
  let flushing: Promise<unknown> = Promise.resolve();
  const sent = new Map<string, string>();

  /** Serialises read-modify-write so adding during a flush cannot lose a draft. */
  const change = (fn: (drafts: Draft[]) => Draft[]) => {
    const next = chain.then(async () => deps.write(fn(await deps.read())));
    chain = next.catch(() => {});
    return next;
  };
  const replace = (draft: Draft) => change((all) => all.map((d) => (d.id === draft.id ? draft : d)));

  async function discard(id: string) {
    const draft = (await deps.read()).find((d) => d.id === id);
    await change((all) => all.filter((d) => d.id !== id));
    draft?.photos.forEach((p) => deps.removePhoto(p.uri));
  }

  async function send(draft: Draft) {
    try {
      for (const photo of draft.photos) {
        if (photo.scanId) continue;
        photo.scanId = await deps.scan(photo.uri);
        await replace(draft); // a later failure does not pay for this scan again
      }
      const signalId = await deps.submit({ ...draft.form, scanIds: draft.photos.map((p) => p.scanId!) }, draft.id);
      if (signalId) sent.set(draft.id, signalId);
      await discard(draft.id);
    } catch (error) {
      draft.attempts += 1;
      if (isTemporary(error)) draft.nextAttemptAt = now() + backoffMs(draft.attempts);
      else draft.error = (error as ApiError).code;
      await replace(draft);
    }
  }

  return {
    list: deps.read,
    sentId: (draftId: string) => sent.get(draftId),
    discard,
    add: (draft: Draft) => change((all) => [...all, draft]),
    /** User asked to try again, optionally changing the form (for example confirming a duplicate). */
    retry: async (id: string, form: Partial<Draft['form']> = {}) =>
      change((all) => all.map((d) => (d.id === id ? { ...d, form: { ...d.form, ...form }, error: undefined, nextAttemptAt: 0 } : d))),
    /** `force` ignores backoff (the user pressed send). Runs are queued, never parallel. */
    flush(force = false): Promise<void> {
      const run = flushing.then(async () => {
        for (const draft of await deps.read()) {
          if (!draft.error && (force || draft.nextAttemptAt <= now())) await send(draft);
        }
      });
      flushing = run.catch(() => {});
      return run;
    }
  };
}
