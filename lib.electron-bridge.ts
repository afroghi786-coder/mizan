// lib.electron-bridge.ts - پل ارتباطی بین React Native و Electron SQLite
// این فایل فقط در محیط Electron (ویندوز) لود می‌شود

declare global {
  interface Window {
    mizanDB?: {
      // Key-Value operations (برای lib.storage.ts)
      kvGet: (key: string) => Promise<string | null>;
      kvSet: (key: string, value: string) => Promise<void>;
      kvDelete: (key: string) => Promise<void>;
      kvGetAll: () => Promise<string[]>;
      
      // Data operations (برای lib.offline.ts)
      getAll: (table: string) => Promise<any[]>;
      getOne: (table: string, id: number) => Promise<any>;
      insert: (table: string, data: any) => Promise<any>;
      update: (table: string, id: number, data: any) => Promise<void>;
      delete: (table: string, id: number) => Promise<void>;
      search: (table: string, field: string, query: string) => Promise<any[]>;
    };
  }
}

export const isElectron = (): boolean => {
  return typeof window !== 'undefined' && !!(window as any).mizanDB;
};

export const electronDB = () => {
  if (!isElectron()) {
    throw new Error('Electron DB is not available');
  }
  return (window as any).mizanDB;
};

// ===== Key-Value API (برای lib.storage.ts) =====
export const kvGet = async (key: string): Promise<string | null> => {
  const db = electronDB();
  return db.kvGet(key);
};

export const kvSet = async (key: string, value: string): Promise<void> => {
  const db = electronDB();
  await db.kvSet(key, value);
};

export const kvDelete = async (key: string): Promise<void> => {
  const db = electronDB();
  await db.kvDelete(key);
};

export const kvGetAll = async (): Promise<string[]> => {
  const db = electronDB();
  return db.kvGetAll();
};

// ===== Data API (برای lib.offline.ts) =====
export const getAll = async (table: string): Promise<any[]> => {
  const db = electronDB();
  return db.getAll(table);
};

export const getOne = async (table: string, id: number): Promise<any> => {
  const db = electronDB();
  return db.getOne(table, id);
};

export const insert = async (table: string, data: any): Promise<any> => {
  const db = electronDB();
  return db.insert(table, data);
};

export const update = async (table: string, id: number, data: any): Promise<void> => {
  const db = electronDB();
  await db.update(table, id, data);
};

export const deleteRow = async (table: string, id: number): Promise<void> => {
  const db = electronDB();
  await db.delete(table, id);
};

export const search = async (table: string, field: string, query: string): Promise<any[]> => {
  const db = electronDB();
  return db.search(table, field, query);
};

console.log('✅ Electron Bridge loaded');