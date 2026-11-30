const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const dir = path.join(__dirname, 'dist', '_expo', 'static', 'js', 'web');
if (!fs.existsSync(dir)) {
  console.error('پوشه dist پیدا نشد. لطفا npx expo export -p web را اجرا کنید.');
  process.exit(1);
}

const files = fs.readdirSync(dir).filter(f => f.startsWith('index-') && f.endsWith('.js'));
if (files.length === 0) { console.error('فایل جاوااسکریپت پیدا نشد.'); process.exit(1); }

files.forEach(file => {
  const filePath = path.join(dir, file);
  console.log('🔒 مبهم‌سازی: ' + file);
  const code = fs.readFileSync(filePath, 'utf8');
  const obfuscated = JavaScriptObfuscator.obfuscate(code, {
    compact: true,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    debugProtection: false,
    disableConsoleOutput: false,
    identifierNamesGenerator: 'hexadecimal',
    selfDefending: false,
    stringArray: false,
    stringArrayEncoding: [],
    stringArrayThreshold: 0,
    transformObjectKeys: false,
    unicodeEscapeSequence: false,
  }).getObfuscatedCode();
  fs.writeFileSync(filePath, obfuscated, 'utf8');
  console.log('✅ شد: ' + file);
});
console.log('🎉 همه کدها مبهم شدند.');