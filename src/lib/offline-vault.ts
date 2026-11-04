export interface OfflineVaultRecord {
  id: "ledgerly-offline-v1";
  salt: number[];
  iv: number[];
  ciphertext: number[];
  updatedAt: number;
}

const DB_NAME = "ledgerly-private-offline";
const STORE_NAME = "vault";
const RECORD_ID = "ledgerly-offline-v1";
const PBKDF2_ITERATIONS = 310_000;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open private offline storage."));
  });
}

function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return material.then((key) =>
    crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: Uint8Array.from(salt), iterations: PBKDF2_ITERATIONS },
      key,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    ),
  );
}

export async function saveOfflineVault(passphrase: string, value: unknown): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  const record: OfflineVaultRecord = {
    id: RECORD_ID,
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(ciphertext)),
    updatedAt: Date.now(),
  };
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save encrypted offline data."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Saving encrypted offline data was cancelled."));
  });
  db.close();
}

export async function hasOfflineVault(): Promise<boolean> {
  const db = await openDatabase();
  const exists = await new Promise<boolean>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(RECORD_ID);
    request.onsuccess = () => resolve(Boolean(request.result));
    request.onerror = () => reject(request.error ?? new Error("Could not read offline storage."));
  });
  db.close();
  return exists;
}

export async function loadOfflineVault<T>(passphrase: string): Promise<T> {
  const db = await openDatabase();
  const record = await new Promise<OfflineVaultRecord | undefined>((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(RECORD_ID);
    request.onsuccess = () => resolve(request.result as OfflineVaultRecord | undefined);
    request.onerror = () => reject(request.error ?? new Error("Could not read offline storage."));
  });
  db.close();
  if (!record) throw new Error("Offline access has not been set up on this device.");

  const key = await deriveKey(passphrase, new Uint8Array(record.salt));
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(record.iv) },
      key,
      new Uint8Array(record.ciphertext),
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    throw new Error("That passphrase could not unlock the encrypted data on this device.");
  }
}

export async function clearOfflineVault(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(RECORD_ID);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not remove offline data."));
  });
  db.close();
}
