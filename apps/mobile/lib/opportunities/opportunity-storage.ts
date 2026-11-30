/**
 * Reads and writes the Opportunities record (`opportunity-record.ts`), sealed on the phone
 * with the vault key. Every change goes through one queue, so a reminder sync can never write
 * back answers that a Log out has just erased. Nothing here is uploaded or logged.
 */

import { cancelScheduledByPrefix } from '../vault/expiry-reminders';
import {
  deleteSealedRecord,
  readSealedRecord,
  VaultUnreadableError,
  writeSealedRecord,
} from '../vault/vault-storage';
import {
  EMPTY_OPPORTUNITY_RECORD,
  type OpportunityRecord,
  parseOpportunityRecord,
  serialiseOpportunityRecord,
} from './opportunity-record';

/** Every scheme alert's notification id starts with this (`reminder-plan.ts`). */
const REMINDER_PREFIX = 'scheme.';

let queue: Promise<unknown> = Promise.resolve();

function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

const listeners = new Set<() => void>();

/** Called after the record changes, never with what changed. Returns an unsubscribe. */
export function onOpportunitiesUpdated(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function signalUpdated(): void {
  for (const listener of listeners) listener();
}

/**
 * A record that can never be opened again, or is not valid, counts as empty: the answers take
 * seconds to give again. A keystore that is merely out of reach throws, so nothing is
 * overwritten.
 */
async function read(): Promise<OpportunityRecord> {
  let text: string | null;
  try {
    text = await readSealedRecord();
  } catch (error) {
    if (error instanceof VaultUnreadableError) return EMPTY_OPPORTUNITY_RECORD;
    throw error;
  }
  return (text && parseOpportunityRecord(text)) || EMPTY_OPPORTUNITY_RECORD;
}

export function readOpportunityRecord(): Promise<OpportunityRecord> {
  return exclusive(read);
}

/** Applies `change` and saves it. Returning the same record writes nothing. */
export function updateOpportunityRecord(
  change: (record: OpportunityRecord) => OpportunityRecord | Promise<OpportunityRecord>,
): Promise<OpportunityRecord> {
  return exclusive(async () => {
    const current = await read();
    const next = await change(current);
    if (next !== current) {
      await writeSealedRecord(serialiseOpportunityRecord(next));
      signalUpdated();
    }
    return next;
  });
}

/**
 * Erases the answers, follows and seen list, and cancels every scheme alert — for Log out and
 * Delete account. Never throws: leaving an account must not stop half way over this.
 */
export function forgetOpportunities(): Promise<void> {
  return exclusive(async () => {
    try {
      deleteSealedRecord();
    } catch {
      // Sealed with a key only this phone holds.
    }
    try {
      await cancelScheduledByPrefix(REMINDER_PREFIX);
    } catch {
      // A build without notifications has none to cancel.
    }
    signalUpdated();
  });
}
