// audit-invoice-capture-consumer.cjs
// فقط خواندنی — جستجوی consumer صف __mizanInvoiceCaptureQueue
const fs = require('fs');
const path = require('path');

console.log('════════════════════════════════════════');
console.log('🔍 جستجوی __mizanInvoiceCaptureQueue در کل پروژه');
console.log('════════════════════════════════════════\n');

const SKIP = new Set(['node_modules', '.git', '.expo', 'android', 'ios', 'dist']);

function walk(dir) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const it of items) {
    if (SKIP.has(it.name)) continue;
    if (it.name.startsWith('backup-')) continue;
    if (it.name.startsWith('assistant-audit-')) continue;
    if (it.name.startsWith('whole-app-audit-')) continue;
    const full = path.join(dir, it.name);
    if (it.isDirectory()) { walk(full); continue; }
    if (!/\.(ts|tsx|js|jsx)$/.test(it.name)) continue;
    let txt = '';
    try { txt = fs.readFileSync(full, 'utf8'); } catch { continue; }
    const lines = txt.split('\n');
    lines.forEach((l, i) => {
      if (/__mizanInvoiceCaptureQueue|__mizanInvoiceCaptureTick/.test(l)) {
        console.log(full + ':' + (i + 1) + ': ' + l.trim().slice(0, 200));
      }
    });
  }
}

walk('.');

console.log('\n════════════════════════════════════════');
console.log('📄 lib.invoice.capture.ts کامل');
console.log('════════════════════════════════════════');
const file = 'lib.invoice.capture.ts';
if (fs.existsSync(file)) {
  const S = fs.readFileSync(file, 'utf8');
  console.log(S.slice(0, 3000));
} else console.log('❌ پیدا نشد');

console.log('\n✅ پایان — هیچ کدی تغییر نکرد');