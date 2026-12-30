// Minimal valid multi-page PDF (Helvetica text + a coloured box per page).
// Usage: make-pdf.js <out.pdf> [title] [body lines separated by |]
const fs = require('fs');
const pages = 3, objs = [];
const title = process.argv[3] || 'FocusVault page';
const lines = (process.argv[4] || 'This is a test document for the in-app PDF reader.').split('|');
objs.push('<< /Type /Catalog /Pages 2 0 R >>');
const kids = []; for (let i = 0; i < pages; i++) kids.push(`${4 + i * 2} 0 R`);
objs.push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`);
objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
for (let i = 0; i < pages; i++) {
  const content = `0.85 0.2 0.35 rg 72 600 451 120 re f BT /F1 36 Tf 1 1 1 rg 100 650 Td (${title} ${i + 1}) Tj ET` + lines.map((l, j) => ` BT /F1 14 Tf 0 0 0 rg 72 ${560 - j * 24} Td (${l}) Tj ET`).join('');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
}
let out = '%PDF-1.4\n'; const offs = [];
objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const x = out.length;
out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
fs.writeFileSync(process.argv[2], out);
