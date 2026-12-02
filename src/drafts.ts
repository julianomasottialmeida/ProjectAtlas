import type { Graph } from './model';

export type Draft = {id: string; projectId: string; revision: number; graph: Graph; updatedAt: number};

function openDrafts(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('projectatlas', 1);
    request.onupgradeneeded = () => {
      const drafts = request.result.createObjectStore('drafts', {keyPath: 'id'});
      drafts.createIndex('projectUpdated', ['projectId', 'updatedAt']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function useDrafts<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDrafts();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', mode);
      const request = operation(transaction.objectStore('drafts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export async function findDraft(projectId: string): Promise<Draft | undefined> {
  const cursor = await useDrafts('readonly', store => {
    const range = IDBKeyRange.bound([projectId, 0], [projectId, Number.MAX_SAFE_INTEGER]);
    return store.index('projectUpdated').openCursor(range, 'prev');
  });
  return cursor?.value;
}

export async function writeDraft(draft: Draft) {
  await useDrafts('readwrite', store => store.put(draft));
}

export async function clearDraft(id: string) {
  await useDrafts('readwrite', store => store.delete(id));
}
