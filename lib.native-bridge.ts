// lib.native-bridge.ts - فقط در محیط Electron (ویندوز) استفاده می‌شود
// نسخه وب و موبایل این فایل را لود نمی‌کنند

declare global {
  interface Window {
    mizanDB?: {
      createInvoice: (data: any) => Promise<any>;
      getInvoices: (limit?: number, offset?: number) => Promise<any[]>;
      searchInvoices: (query: string, limit?: number) => Promise<any[]>;
      getInvoice: (id: number) => Promise<any>;
      updateInvoice: (id: number, data: any) => Promise<any>;
      deleteInvoice: (id: number) => Promise<boolean>;
      createCustomer: (data: any) => Promise<any>;
      getCustomers: (limit?: number, offset?: number) => Promise<any[]>;
      searchCustomers: (query: string, limit?: number) => Promise<any[]>;
      createPayment: (data: any) => Promise<any>;
      getPaymentsByInvoice: (invoiceId: number) => Promise<any[]>;
      getLedger: (customerName: string, limit?: number) => Promise<any[]>;
      getStats: () => Promise<any>;
    };
  }
}

export const isNativeDB = (): boolean => {
  return typeof window !== 'undefined' && !!window.mizanDB;
};

export const nativeDB = () => {
  if (!isNativeDB()) {
    throw new Error('Native DB is not available');
  }
  return window.mizanDB!;
};

// Wrapper functions که با API فعلی lib.offline.ts سازگار هستند
export const nativeGetAll = async (table: string): Promise<any[]> => {
  const db = nativeDB();
  
  switch (table) {
    case 'invoices':
      return db.getInvoices(10000, 0);
    case 'customers':
      return db.getCustomers(10000, 0);
    default:
      return [];
  }
};

export const nativeSearch = async (table: string, query: string): Promise<any[]> => {
  const db = nativeDB();
  
  switch (table) {
    case 'invoices':
      return db.searchInvoices(query, 100);
    case 'customers':
      return db.searchCustomers(query, 100);
    default:
      return [];
  }
};

export const nativeInsert = async (table: string, data: any): Promise<any> => {
  const db = nativeDB();
  
  switch (table) {
    case 'invoices':
      return db.createInvoice(data);
    case 'customers':
      return db.createCustomer(data);
    default:
      return null;
  }
};

console.log('✅ Native DB Bridge loaded');