import { formatSafetyNumber } from '@chatme/shared';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const input = data instanceof Uint8Array ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer) : data;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', input);
  return bytesToHex(new Uint8Array(digest));
}

export interface IdentityKeyBundle {
  publicKeyBase64: string;
  privateKeyBase64: string;
  fingerprintSha256: string;
}

export async function generateIdentityKeyPair(): Promise<IdentityKeyBundle> {
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits'],
  );

  const [spki, pkcs8] = await Promise.all([
    globalThis.crypto.subtle.exportKey('spki', keyPair.publicKey),
    globalThis.crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
  ]);

  const publicKeyBase64 = bytesToBase64(new Uint8Array(spki));
  const privateKeyBase64 = bytesToBase64(new Uint8Array(pkcs8));
  const fingerprintSha256 = await sha256Hex(spki);

  return { publicKeyBase64, privateKeyBase64, fingerprintSha256 };
}

async function derivePinWrappingKey(
  pin: string,
  saltBytes: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface KeyBackupBlob {
  encryptedPrivateKey: string;
  kdfSalt: string;
  kdfIterations: number;
  iv: string;
}

export async function wrapPrivateKeyWithPin(
  privateKeyBase64: string,
  pin: string,
  iterations = 310000,
): Promise<KeyBackupBlob> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await derivePinWrappingKey(pin, salt, iterations);

  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    textEncoder.encode(privateKeyBase64),
  );

  return {
    encryptedPrivateKey: bytesToBase64(new Uint8Array(encrypted)),
    kdfSalt: bytesToBase64(salt),
    kdfIterations: iterations,
    iv: bytesToBase64(iv),
  };
}

export async function unwrapPrivateKeyWithPin(
  backup: KeyBackupBlob,
  pin: string,
): Promise<string> {
  const salt = base64ToBytes(backup.kdfSalt);
  const iv = base64ToBytes(backup.iv);
  const cipherBytes = base64ToBytes(backup.encryptedPrivateKey);
  const wrappingKey = await derivePinWrappingKey(pin, salt, backup.kdfIterations);

  try {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      wrappingKey,
      cipherBytes,
    );
    return textDecoder.decode(decrypted);
  } catch {
    throw new Error('Incorrect Recovery PIN');
  }
}

export async function generateRoomKey(): Promise<string> {
  const key = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const raw = await globalThis.crypto.subtle.exportKey('raw', key);
  return bytesToBase64(new Uint8Array(raw));
}

async function derivePairwiseWrapKey(
  myPrivateKeyBase64: string,
  peerPublicKeyBase64: string,
): Promise<CryptoKey> {
  const [privKey, pubKey] = await Promise.all([
    globalThis.crypto.subtle.importKey(
      'pkcs8',
      base64ToBytes(myPrivateKeyBase64),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    ),
    globalThis.crypto.subtle.importKey(
      'spki',
      base64ToBytes(peerPublicKeyBase64),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    ),
  ]);

  const sharedBits = await globalThis.crypto.subtle.deriveBits(
    { name: 'ECDH', public: pubKey },
    privKey,
    256,
  );

  const hkdfKey = await globalThis.crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, [
    'deriveKey',
  ]);

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: textEncoder.encode('chatme-room-key-wrap-v1'),
      info: textEncoder.encode('aes-256-gcm'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapRoomKeyForPeer(
  roomKeyBase64: string,
  myPrivateKeyBase64: string,
  peerPublicKeyBase64: string,
): Promise<string> {
  const wrapKey = await derivePairwiseWrapKey(myPrivateKeyBase64, peerPublicKeyBase64);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrapKey,
    textEncoder.encode(roomKeyBase64),
  );
  // Store as iv.ciphertext
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function unwrapRoomKeyFromPeer(
  wrappedPayload: string,
  myPrivateKeyBase64: string,
  senderPublicKeyBase64: string,
): Promise<string> {
  const [ivB64, cipherB64] = wrappedPayload.split('.');
  if (!ivB64 || !cipherB64) throw new Error('Malformed key envelope');
  const wrapKey = await derivePairwiseWrapKey(myPrivateKeyBase64, senderPublicKeyBase64);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
    wrapKey,
    base64ToBytes(cipherB64),
  );
  return textDecoder.decode(decrypted);
}

async function importRoomAesKey(roomKeyBase64: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    base64ToBytes(roomKeyBase64),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptMessageText(
  plaintext: string,
  roomKeyBase64: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await importRoomAesKey(roomKeyBase64);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(plaintext),
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptMessageText(
  ciphertextBase64: string,
  ivBase64: string,
  roomKeyBase64: string,
): Promise<string> {
  if (ciphertextBase64 === '__DELETED__') return '';
  const key = await importRoomAesKey(roomKeyBase64);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivBase64) },
    key,
    base64ToBytes(ciphertextBase64),
  );
  return textDecoder.decode(decrypted);
}

export async function encryptFileForUpload(buffer: ArrayBuffer): Promise<{
  encryptedBlob: Blob;
  fileKeyBase64: string;
  fileIvBase64: string;
  sha256Checksum: string;
}> {
  const fileKeyBase64 = await generateRoomKey();
  const key = await importRoomAesKey(fileKeyBase64);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buffer);
  const sha256Checksum = await sha256Hex(buffer);
  return {
    encryptedBlob: new Blob([encrypted], { type: 'application/octet-stream' }),
    fileKeyBase64,
    fileIvBase64: bytesToBase64(iv),
    sha256Checksum,
  };
}

export async function decryptDownloadedFile(
  encryptedBuffer: ArrayBuffer,
  fileKeyBase64: string,
  fileIvBase64: string,
  expectedSha256: string,
): Promise<ArrayBuffer> {
  const key = await importRoomAesKey(fileKeyBase64);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(fileIvBase64) },
    key,
    encryptedBuffer,
  );
  const actualSha = await sha256Hex(decrypted);
  if (actualSha !== expectedSha256) {
    throw new Error('File integrity check failed (SHA-256 mismatch)');
  }
  return decrypted;
}

export async function computePairSafetyNumber(
  publicKeyA: string,
  publicKeyB: string,
): Promise<string> {
  const sorted = [publicKeyA, publicKeyB].sort().join(':');
  const hex = await sha256Hex(textEncoder.encode(sorted));
  return formatSafetyNumber(hex);
}
