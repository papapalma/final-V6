/**
 * Encryption Utility for Secure Token Storage
 *
 * Uses Web Crypto API (AES-256-GCM) to encrypt authentication tokens before
 * storing them in browser/PWA storage.
 *
 * Security Model:
 * - Persistent mode ("Keep me signed in" ON, default for PWA):
 *     Stores a non-extractable AES-256-GCM `CryptoKey` inside IndexedDB
 *     (`bmdc_auth_keystore`), preventing JS from reading raw key material out
 *     of `localStorage`. Ciphertext is prefixed `enc:v2:`.
 *     Automatically falls back to `enc:v1:` key storage when IndexedDB is
 *     unavailable (e.g., jsdom tests or restricted private modes).
 * - Session-only mode ("Keep me signed in" OFF):
 *     Uses an ephemeral hex key in `sessionStorage` (`enc:v1:`) wiped on close.
 * - Backward-compatible: transparently decrypts existing `enc:v1:` tokens.
 */

import {
  AUTH_ENCRYPTION_KEY,
  getActiveAuthStorage,
  getAuthItem,
  getRememberMePreference,
  getWriteAuthStorage,
  removeAuthItem,
  setAuthItem,
} from './authStorage';

const ALGORITHM = {
  name: 'AES-GCM',
  length: 256,
};

const ENCRYPTION_PREFIX_V1 = 'enc:v1:';
const ENCRYPTION_PREFIX_V2 = 'enc:v2:';

const KEYSTORE_DB_NAME = 'bmdc_auth_keystore';
const KEYSTORE_STORE_NAME = 'keys';
const KEYSTORE_KEY_ID = 'persistent-aes-gcm-v2';

// In-memory caches so repeated API requests skip redundant IDB / WebCrypto work
const decryptedTokenCache = new Map<string, { ciphertext: string; plaintext: string }>();
let cachedPersistentKey: CryptoKey | null = null;

function hasWebCrypto(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto?.subtle);
}

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openKeystoreDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEYSTORE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
        db.createObjectStore(KEYSTORE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open keystore DB'));
  });
}

async function readKeyFromIndexedDB(): Promise<CryptoKey | null> {
  if (!hasIndexedDB()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openKeystoreDB();
    return await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = db!.transaction(KEYSTORE_STORE_NAME, 'readonly');
      const store = tx.objectStore(KEYSTORE_STORE_NAME);
      const req = store.get(KEYSTORE_KEY_ID);
      req.onsuccess = () => resolve((req.result as CryptoKey) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function writeKeyToIndexedDB(key: CryptoKey): Promise<boolean> {
  if (!hasIndexedDB()) return false;
  let db: IDBDatabase | null = null;
  try {
    db = await openKeystoreDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(KEYSTORE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(KEYSTORE_STORE_NAME);
      const req = store.put(key, KEYSTORE_KEY_ID);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

async function deleteKeyFromIndexedDB(): Promise<void> {
  if (!hasIndexedDB()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await Promise.race<IDBDatabase | null>([
      openKeystoreDB(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ]);
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(KEYSTORE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(KEYSTORE_STORE_NAME);
      const req = store.delete(KEYSTORE_KEY_ID);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB cleanup failures
  } finally {
    db?.close();
  }
}

async function getOrCreatePersistentCryptoKey(createIfMissing: boolean): Promise<CryptoKey | null> {
  if (!hasWebCrypto() || !hasIndexedDB()) return null;
  if (cachedPersistentKey) return cachedPersistentKey;

  const existing = await readKeyFromIndexedDB();
  if (existing) {
    cachedPersistentKey = existing;
    return existing;
  }

  if (!createIfMissing) return null;

  try {
    // Non-extractable key: JS cannot read or export raw key bytes
    const generated = await window.crypto.subtle.generateKey(
      ALGORITHM,
      false,
      ['encrypt', 'decrypt']
    );
    const saved = await writeKeyToIndexedDB(generated);
    if (!saved) return null;
    cachedPersistentKey = generated;
    return generated;
  } catch {
    return null;
  }
}

function getOrCreateV1HexKey(createIfMissing = true): string | null {
  const activeStore = getActiveAuthStorage();
  const writeStore = getWriteAuthStorage();

  let key = getAuthItem(AUTH_ENCRYPTION_KEY);

  if (!key && createIfMissing) {
    const randomBytes = new Uint8Array(32); // 256 bits
    window.crypto.getRandomValues(randomBytes);
    key = Array.from(randomBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    try {
      (writeStore ?? activeStore)?.setItem(AUTH_ENCRYPTION_KEY, key);
    } catch {
      console.warn('[Encryption] Could not persist fallback encryption key');
    }
  }

  return key;
}

async function importV1CryptoKey(hexKey: string, usage: KeyUsage): Promise<CryptoKey> {
  const keyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    keyBytes[i] = parseInt(hexKey.substring(i * 2, i * 2 + 2), 16);
  }
  return window.crypto.subtle.importKey('raw', keyBytes, ALGORITHM, false, [usage]);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encrypt a token for storage using AES-256-GCM.
 */
export async function encryptToken(token: string): Promise<string> {
  try {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const tokenBuffer = new TextEncoder().encode(token);

    // Prefer non-extractable IndexedDB CryptoKey in persistent mode
    if (getRememberMePreference()) {
      const persistentKey = await getOrCreatePersistentCryptoKey(true);
      if (persistentKey) {
        const ciphertext = await window.crypto.subtle.encrypt(
          { name: ALGORITHM.name, iv },
          persistentKey,
          tokenBuffer
        );
        const combined = new Uint8Array(iv.length + ciphertext.byteLength);
        combined.set(iv, 0);
        combined.set(new Uint8Array(ciphertext), iv.length);
        return `${ENCRYPTION_PREFIX_V2}${bytesToBase64(combined)}`;
      }
    }

    // Fallback (session-only mode or environments without IndexedDB)
    const hexKey = getOrCreateV1HexKey(true);
    if (!hexKey) {
      throw new Error('Encryption key unavailable');
    }
    const key = await importV1CryptoKey(hexKey, 'encrypt');
    const ciphertext = await window.crypto.subtle.encrypt(
      { name: ALGORITHM.name, iv },
      key,
      tokenBuffer
    );

    const combined = new Uint8Array(iv.length + ciphertext.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(ciphertext), iv.length);
    return `${ENCRYPTION_PREFIX_V1}${bytesToBase64(combined)}`;
  } catch (error) {
    console.error('[Encryption] Failed to encrypt token:', error);
    throw new Error('Token encryption failed');
  }
}

/**
 * Decrypt a token from storage (`enc:v2:` IndexedDB key or `enc:v1:` hex key).
 */
export async function decryptToken(encryptedData: string): Promise<string> {
  try {
    if (encryptedData.startsWith(ENCRYPTION_PREFIX_V2)) {
      const base64 = encryptedData.slice(ENCRYPTION_PREFIX_V2.length);
      const combined = base64ToBytes(base64);
      const iv = combined.slice(0, 12);
      const ciphertext = combined.slice(12);

      const persistentKey = await getOrCreatePersistentCryptoKey(false);
      if (!persistentKey) {
        throw new Error('Persistent encryption key not found');
      }

      const decrypted = await window.crypto.subtle.decrypt(
        { name: ALGORITHM.name, iv },
        persistentKey,
        ciphertext
      );
      return new TextDecoder().decode(decrypted);
    }

    if (!encryptedData.startsWith(ENCRYPTION_PREFIX_V1)) {
      throw new Error('Invalid encrypted data format');
    }

    const base64 = encryptedData.slice(ENCRYPTION_PREFIX_V1.length);
    const combined = base64ToBytes(base64);
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);

    const hexKey = getOrCreateV1HexKey(false);
    if (!hexKey) {
      throw new Error('Fallback encryption key not found');
    }
    const key = await importV1CryptoKey(hexKey, 'decrypt');
    const decrypted = await window.crypto.subtle.decrypt(
      { name: ALGORITHM.name, iv },
      key,
      ciphertext
    );

    return new TextDecoder().decode(decrypted);
  } catch (error) {
    console.error('[Encryption] Failed to decrypt token:', error);
    throw new Error('Token decryption failed');
  }
}

/**
 * Safely get encrypted token from persistent/session auth storage.
 */
export async function getEncryptedToken(key: string): Promise<string | null> {
  try {
    const encrypted = getAuthItem(key);
    if (!encrypted) {
      decryptedTokenCache.delete(key);
      return null;
    }

    const cached = decryptedTokenCache.get(key);
    if (cached && cached.ciphertext === encrypted) {
      return cached.plaintext;
    }

    try {
      const plaintext = await decryptToken(encrypted);
      decryptedTokenCache.set(key, { ciphertext: encrypted, plaintext });
      return plaintext;
    } catch (decryptError) {
      console.warn('[Encryption] Token decryption failed - clearing old token', decryptError);
      decryptedTokenCache.delete(key);
      removeAuthItem(key);
      return null;
    }
  } catch (error) {
    console.error('[Encryption] Failed to retrieve encrypted token:', error);
    return null;
  }
}

/**
 * Safely encrypt and store a token in the active auth storage.
 */
export async function setEncryptedToken(key: string, token: string): Promise<void> {
  try {
    const encrypted = await encryptToken(token);
    setAuthItem(key, encrypted);
    decryptedTokenCache.set(key, { ciphertext: encrypted, plaintext: token });
  } catch (error) {
    console.error('[Encryption] Failed to store encrypted token:', error);
    throw error;
  }
}

/**
 * Remove token from both localStorage and sessionStorage.
 */
export function removeEncryptedToken(key: string): void {
  try {
    decryptedTokenCache.delete(key);
    removeAuthItem(key);
  } catch (error) {
    console.error('[Encryption] Failed to remove encrypted token:', error);
  }
}

/**
 * Clear all encrypted tokens from both storages (used on logout).
 */
export function clearAllEncryptedTokens(keys: string[]): void {
  keys.forEach((key) => {
    removeEncryptedToken(key);
  });
}

/**
 * Clear encryption key material from memory, IndexedDB, localStorage, and sessionStorage.
 */
export async function clearEncryptionKey(): Promise<void> {
  cachedPersistentKey = null;
  decryptedTokenCache.clear();
  removeAuthItem(AUTH_ENCRYPTION_KEY);
  await deleteKeyFromIndexedDB();
}
