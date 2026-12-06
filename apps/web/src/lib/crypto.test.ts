import { describe, expect, it } from 'vitest';
import {
  computePairSafetyNumber,
  decryptDownloadedFile,
  decryptMessageText,
  encryptFileForUpload,
  encryptMessageText,
  generateIdentityKeyPair,
  generateRoomKey,
  unwrapPrivateKeyWithPin,
  unwrapRoomKeyFromPeer,
  wrapPrivateKeyWithPin,
  wrapRoomKeyForPeer,
} from './crypto';

describe('Web Crypto E2EE engine', () => {
  it('wraps and unwraps identity private key with Recovery PIN and rejects wrong PIN', async () => {
    const bundle = await generateIdentityKeyPair();
    expect(bundle.fingerprintSha256).toHaveLength(64);

    const backup = await wrapPrivateKeyWithPin(bundle.privateKeyBase64, '482910', 100000);
    const restored = await unwrapPrivateKeyWithPin(backup, '482910');
    expect(restored).toBe(bundle.privateKeyBase64);

    await expect(unwrapPrivateKeyWithPin(backup, '000000')).rejects.toThrow(
      'Incorrect Recovery PIN',
    );
  });

  it('derives shared ECDH room key and encrypts/decrypts messages end-to-end', async () => {
    const alice = await generateIdentityKeyPair();
    const bob = await generateIdentityKeyPair();
    const roomKey = await generateRoomKey();

    const wrappedForBob = await wrapRoomKeyForPeer(
      roomKey,
      alice.privateKeyBase64,
      bob.publicKeyBase64,
    );
    const unwrappedByBob = await unwrapRoomKeyFromPeer(
      wrappedForBob,
      bob.privateKeyBase64,
      alice.publicKeyBase64,
    );
    expect(unwrappedByBob).toBe(roomKey);

    const encrypted = await encryptMessageText('Secret hello WhatsApp-style!', roomKey);
    expect(encrypted.ciphertext).not.toContain('Secret hello');

    const decrypted = await decryptMessageText(encrypted.ciphertext, encrypted.iv, unwrappedByBob);
    expect(decrypted).toBe('Secret hello WhatsApp-style!');
  });

  it('encrypts & verifies file integrity with SHA-256 checksum', async () => {
    const bytes = new TextEncoder().encode('Confidential attachment bytes').buffer;
    const { encryptedBlob, fileKeyBase64, fileIvBase64, sha256Checksum } =
      await encryptFileForUpload(bytes);
    const cipherBuf = await encryptedBlob.arrayBuffer();
    const decrypted = await decryptDownloadedFile(
      cipherBuf,
      fileKeyBase64,
      fileIvBase64,
      sha256Checksum,
    );
    expect(new TextDecoder().decode(decrypted)).toBe('Confidential attachment bytes');
  });

  it('produces identical safety number regardless of key order', async () => {
    const alice = await generateIdentityKeyPair();
    const bob = await generateIdentityKeyPair();
    const code1 = await computePairSafetyNumber(alice.publicKeyBase64, bob.publicKeyBase64);
    const code2 = await computePairSafetyNumber(bob.publicKeyBase64, alice.publicKeyBase64);
    expect(code1).toBe(code2);
    expect(code1.split(' ')).toHaveLength(12);
  });
});
