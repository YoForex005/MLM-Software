import { hash, verify } from '@node-rs/argon2';
import { AppError } from './errors.js';

const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
} as const;

class Semaphore {
  private active = 0;

  constructor(
    private readonly name: string,
    private readonly maxConcurrent: number,
  ) {}

  get inFlight(): number {
    return this.active;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      throw new AppError(
        429,
        'CRYPTO_BUSY',
        `Authentication concurrency limit reached (${this.name}); retry shortly.`,
      );
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
    }
  }
}

export interface Argon2Semaphores {
  login: Semaphore;
  txn: Semaphore;
}

let semaphores: Argon2Semaphores = {
  login: new Semaphore('login', 2),
  txn: new Semaphore('transaction_password', 1),
};

export function configureArgon2Semaphores(loginMax: number, txnMax: number): void {
  semaphores = {
    login: new Semaphore('login', Math.max(1, loginMax)),
    txn: new Semaphore('transaction_password', Math.max(1, txnMax)),
  };
}

export function getArgon2SemaphoreStats(): { loginInFlight: number; txnInFlight: number } {
  return {
    loginInFlight: semaphores.login.inFlight,
    txnInFlight: semaphores.txn.inFlight,
  };
}

export async function hashLoginPassword(password: string): Promise<string> {
  return semaphores.login.run(() => hash(password, ARGON2_OPTIONS));
}

export async function verifyLoginPassword(passwordHash: string, password: string): Promise<boolean> {
  return semaphores.login.run(async () => {
    try {
      return await verify(passwordHash, password, ARGON2_OPTIONS);
    } catch {
      return false;
    }
  });
}

export async function hashTxnPassword(password: string): Promise<string> {
  return semaphores.txn.run(() => hash(password, ARGON2_OPTIONS));
}

export async function verifyTxnPassword(passwordHash: string, password: string): Promise<boolean> {
  return semaphores.txn.run(async () => {
    try {
      return await verify(passwordHash, password, ARGON2_OPTIONS);
    } catch {
      return false;
    }
  });
}

/**
 * Performs a dummy Argon2id verify inside the login semaphore to equalize response
 * timing when a user code does not exist or is ineligible for sign-in.
 */
let dummyHashPromise: Promise<string> | null = null;
export async function verifyDummyLoginPassword(candidate: string): Promise<void> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash('vantora-constant-time-dummy-password-never-used', ARGON2_OPTIONS);
  }
  const dummyHash = await dummyHashPromise;
  await verifyLoginPassword(dummyHash, candidate).catch(() => false);
}
