import { createECDH } from 'node:crypto';
import { createPublicClient, getAddress, http, isAddress, keccak256, parseAbiItem } from 'viem';
import { bsc } from 'viem/chains';
import { HDKey } from 'viem/accounts';
import type { AppEnv } from '../config/env.js';

export const BSC_CHAIN_ID = 56;
export const BSC_USDT_ADDRESS_LOWER = '0x55d398326f99059ff775485246999027b3197955';
export const BSC_USDT_DECIMALS = 18;
export const TRANSFER_TOPIC_0 =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const BURN_ADDRESSES = new Set([
  '0x0000000000000000000000000000000000000000',
  '0x000000000000000000000000000000000000dead',
  BSC_USDT_ADDRESS_LOWER,
]);

export function validateAndNormalizeBep20Address(raw: string): {
  valid: boolean;
  addressLower?: string;
  addressEip55?: string;
  reason?: string;
} {
  const trimmed = raw.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed) || !isAddress(trimmed)) {
    return { valid: false, reason: 'Invalid BEP20 address format' };
  }
  // If mixed case was passed, enforce strict EIP-55 checksum match
  const isAllLower = trimmed === trimmed.toLowerCase();
  const isAllUpper = trimmed.slice(2) === trimmed.slice(2).toUpperCase();
  const eip55 = getAddress(trimmed);
  if (!isAllLower && !isAllUpper && trimmed !== eip55) {
    return { valid: false, reason: 'Invalid EIP-55 checksum' };
  }
  const lower = eip55.toLowerCase();
  if (BURN_ADDRESSES.has(lower)) {
    return { valid: false, reason: 'Burn or USDT contract address is prohibited' };
  }
  return { valid: true, addressLower: lower, addressEip55: eip55 };
}

/**
 * Derives a deterministic BSC EOA deposit address from an account-level BIP-44 xpub
 * (m/44'/60'/0' -> derive /0/{index}). Zero private keys ever touch the server.
 */
export function deriveBep20AddressFromXpub(
  xpub: string,
  derivationIndex: number,
): { addressLower: string; addressEip55: string; fingerprint: string } {
  const root = HDKey.fromExtendedKey(xpub);
  const child = root.deriveChild(0).deriveChild(derivationIndex);
  if (!child.publicKey) {
    throw new Error('Failed to derive public key from xpub');
  }
  const converted = (
    createECDH as unknown as {
      convertKey: (
        key: Uint8Array,
        curve: string,
        inputEnc?: undefined,
        outputEnc?: 'hex',
        format?: 'uncompressed',
      ) => string;
    }
  ).convertKey(child.publicKey, 'secp256k1', undefined, 'hex', 'uncompressed');

  // Strip leading 0x04 byte prefix before Keccak-256
  const pubKeyBody = `0x${converted.slice(2)}` as `0x${string}`;
  const digest = keccak256(pubKeyBody);
  const rawAddr = `0x${digest.slice(-40)}`;
  const eip55 = getAddress(rawAddr);
  return {
    addressLower: eip55.toLowerCase(),
    addressEip55: eip55,
    fingerprint: root.fingerprint.toString(16).padStart(8, '0'),
  };
}

/**
 * Deterministic dev-only synthetic deposit address generator when BSC_XPUB is omitted
 * in local non-production environments. Never used in production!
 */
export function deriveDevDepositAddress(userId: string, derivationIndex: number): {
  addressLower: string;
  addressEip55: string;
  fingerprint: string;
} {
  const seedHex = keccak256(`0x${Buffer.from(`vantora-dev-deposit:${userId}:${derivationIndex}`, 'utf8').toString('hex')}`);
  const eip55 = getAddress(`0x${seedHex.slice(-40)}`);
  return {
    addressLower: eip55.toLowerCase(),
    addressEip55: eip55,
    fingerprint: 'dev00000',
  };
}

export function usdtDecimalToWeiRaw(amount: string): string {
  const trimmed = amount.trim();
  const [wholeRaw = '0', fracRaw = ''] = trimmed.split('.');
  const whole = wholeRaw.replace(/^\+/, '') || '0';
  const frac = fracRaw.padEnd(BSC_USDT_DECIMALS, '0').slice(0, BSC_USDT_DECIMALS);
  const combined = BigInt(whole) * 10n ** BigInt(BSC_USDT_DECIMALS) + BigInt(frac || '0');
  return combined.toString();
}

export interface VerifiedTransferLog {
  chainId: number;
  blockNumber: bigint;
  blockHash: string;
  txHash: string;
  logIndex: number;
  tokenContract: string;
  fromAddr: string;
  toAddr: string;
  amountRaw: bigint;
  finalizedAt: Date;
}

const TRANSFER_ABI_ITEM = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
);

async function verifyTxOnSingleRpc(
  rpcUrl: string,
  txHash: `0x${string}`,
  expectedToLower: string,
  expectedTokenLower: string,
): Promise<VerifiedTransferLog | null> {
  const client = createPublicClient({
    chain: bsc,
    transport: http(rpcUrl, { timeout: 10_000 }),
  });

  const finalizedBlock = await client.getBlock({ blockTag: 'finalized' });
  const receipt = await client.getTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    return null;
  }
  if (finalizedBlock.number === null || receipt.blockNumber > finalizedBlock.number) {
    return null;
  }

  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== expectedTokenLower) continue;
    if (log.topics.length !== 3) continue;
    if (log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC_0) continue;

    const fromTopic = log.topics[1];
    const toTopic = log.topics[2];
    if (!fromTopic || !toTopic) continue;
    const fromAddr = `0x${fromTopic.slice(-40)}`.toLowerCase();
    const toAddr = `0x${toTopic.slice(-40)}`.toLowerCase();
    if (toAddr !== expectedToLower) continue;

    const amountRaw = BigInt(log.data);
    if (amountRaw <= 0n) continue;

    return {
      chainId: BSC_CHAIN_ID,
      blockNumber: receipt.blockNumber,
      blockHash: receipt.blockHash.toLowerCase(),
      txHash: receipt.transactionHash.toLowerCase(),
      logIndex: log.logIndex,
      tokenContract: expectedTokenLower,
      fromAddr,
      toAddr,
      amountRaw,
      finalizedAt: new Date(Number(finalizedBlock.timestamp) * 1000),
    };
  }

  return null;
}

export async function verifyBep20TransferQuorum(
  cfg: AppEnv,
  txHash: string,
  expectedToLower: string,
): Promise<{ status: 'verified'; transfer: VerifiedTransferLog } | { status: 'unconfigured' | 'mismatch' | 'pending' }> {
  const urls = [cfg.BSC_RPC_PRIMARY_URL, cfg.BSC_RPC_SECONDARY_URL].filter(
    (u): u is string => Boolean(u && u.trim().length > 0),
  );
  if (urls.length === 0) {
    return { status: 'unconfigured' };
  }

  const normalizedHash = txHash.trim().toLowerCase() as `0x${string}`;
  const expectedTokenLower = cfg.BSC_USDT_CONTRACT.toLowerCase();
  const results = await Promise.all(
    urls.map((url) =>
      verifyTxOnSingleRpc(url, normalizedHash, expectedToLower.toLowerCase(), expectedTokenLower).catch(
        () => null,
      ),
    ),
  );

  const validResults = results.filter((r): r is VerifiedTransferLog => r !== null);
  if (validResults.length === 0) {
    return { status: 'pending' };
  }
  if (urls.length >= 2 && validResults.length < 2) {
    return { status: 'pending' };
  }
  const first = validResults[0]!;
  for (const other of validResults.slice(1)) {
    if (
      other.txHash !== first.txHash ||
      other.logIndex !== first.logIndex ||
      other.amountRaw !== first.amountRaw ||
      other.toAddr !== first.toAddr ||
      other.blockHash !== first.blockHash
    ) {
      return { status: 'mismatch' };
    }
  }
  return { status: 'verified', transfer: first };
}

export { TRANSFER_ABI_ITEM };
