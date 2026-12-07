// lib.invoice.capture.ts

const __captureTimeout = (promise: Promise<string>, ms: number) =>
  Promise.race([
    promise,
    new Promise<string>((_, reject) => setTimeout(() => reject(new Error('CAPTURE_TIMEOUT')), ms))
  ]);
export function requestInvoiceImage(data: any): Promise<string> {
  return new Promise((resolve) => {
    const g: any = globalThis as any;
    g.__mizanInvoiceCaptureQueue = g.__mizanInvoiceCaptureQueue || [];
    g.__mizanInvoiceCaptureQueue.push({ data, resolve });
    g.__mizanInvoiceCaptureTick = (g.__mizanInvoiceCaptureTick || 0) + 1;
  });
}
