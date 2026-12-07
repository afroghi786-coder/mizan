// lib.invoice.capture.ts
export function requestInvoiceImage(data: any): Promise<string> {
  return new Promise((resolve) => {
    const g: any = globalThis as any;
    g.__mizanInvoiceCaptureQueue = g.__mizanInvoiceCaptureQueue || [];
    g.__mizanInvoiceCaptureQueue.push({ data, resolve });
    g.__mizanInvoiceCaptureTick = (g.__mizanInvoiceCaptureTick || 0) + 1;
  });
}
