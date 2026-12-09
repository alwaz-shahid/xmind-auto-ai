import type { MindMapDocument } from "./model";
import { validateDocument } from "./model";

const DATABASE_NAME = "mindful-maps";
const STORE_NAME = "documents";
const DOCUMENT_KEY = "current";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open local map storage."));
  });
}

export async function loadDocument(): Promise<MindMapDocument | undefined> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database
      .transaction(STORE_NAME, "readonly")
      .objectStore(STORE_NAME)
      .get(DOCUMENT_KEY);
    request.onsuccess = () => {
      try {
        resolve(request.result ? validateDocument(request.result) : undefined);
      } catch (error) {
        reject(error);
      } finally {
        database.close();
      }
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error("Could not read the saved map."));
    };
  });
}

export async function saveDocument(
  document: MindMapDocument,
): Promise<void> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(document, DOCUMENT_KEY);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(
        transaction.error ?? new Error("Could not save the map locally."),
      );
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Local map save was cancelled."));
    };
  });
}
