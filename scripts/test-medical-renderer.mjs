/**
 * Med Atlas Hub — Automated Test Suite for A03-A Medical Lesson Renderer
 * Covers 17 unit/regression fixtures + A02-C real integration fixture + Editor round-trip.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { protectSpecialBlocks, restoreSpecialBlocks } from '../assets/js/editor-roundtrip.js';

const require = createRequire(import.meta.url);
const renderer = require('../assets/js/medical-renderer.js');

const results = [];
async function test(id, name, fn) {
  try {
    const detail = await fn();
    results.push({ id, name, status: 'PASS', detail: detail || 'OK' });
    console.log(`[PASS] ${id} — ${name}: ${detail || 'OK'}`);
  } catch (err) {
    results.push({ id, name, status: 'FAIL', detail: err.message });
    console.error(`[FAIL] ${id} — ${name}: ${err.message}`);
  }
}

// 1. Legacy lesson Markdown (no YAML, no <details> in VIGNETTE/ANSWER)
test('F01', 'Markdown bài cũ (bai-02)', () => {
  const oldMd = fs.readFileSync('content/lao/bai-02-xet-nghiem-lao-va-lao-khang-thuoc.md', 'utf8');
  const res = renderer.parseMedicalMarkdown(oldMd);
  assert.equal(res.frontmatterRaw, '');
  assert.ok(res.stats.ls >= 3);
  assert.ok(res.stats.vignette >= 1);
  assert.ok(res.stats.answer >= 3);
  assert.ok(res.html.includes('med-details--vignette'), 'Legacy VIGNETTE auto-collapsed');
  assert.ok(res.html.includes('med-details--answer'), 'Legacy ANSWER auto-collapsed');
  assert.ok(!res.html.includes('<p><details>'), 'Zero invalid <p><details>');
  return `LS=${res.stats.ls}, VIGNETTE=${res.stats.vignette}, ANSWER=${res.stats.answer}, tables=${res.stats.tables}`;
});

// 2. Markdown without YAML but with body HR (---)
test('F02', 'Markdown không có YAML nhưng có HR ---', () => {
  const md = '# Tiêu đề\n\nĐoạn 1\n\n---\n\nĐoạn 2\n\n---\n\nĐoạn 3';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal(res.frontmatterRaw, '');
  assert.ok(res.html.includes('<hr class="prose-hr" />'));
  assert.ok(res.html.includes('Đoạn 1') && res.html.includes('Đoạn 2'));
  return 'Body HR không bị nhận nhầm thành frontmatter';
});

// 3. Markdown with YAML frontmatter
test('F03', 'Markdown có YAML frontmatter', () => {
  const md = '---\nlesson_id: test-1\naudit_status: AUDITED_WITH_WARNINGS\n---\n\n# Bài test\n\nNội dung.';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal(res.metadata.lesson_id, 'test-1');
  assert.equal(res.metadata.audit_status, 'AUDITED_WITH_WARNINGS');
  assert.ok(!res.html.includes('lesson_id:'), 'YAML stripped from rendered HTML');
  assert.ok(res.html.includes('<h1'));
  return 'Tách YAML sạch, không rò metadata ra HTML';
});

// 4. Missing sources.json graceful handling
test('F04', 'Markdown không có sources.json', () => {
  const res = renderer.parseMedicalMarkdown('# Bài độc lập\n\n> [!NEEDS_REVIEW]\n> Kiểm tra', { sourcesData: null });
  assert.ok(res.html.includes('data-callout="needs_review"'));
  return 'Render bình thường không lỗi khi sourcesData=null';
});

// 5. Invalid JSON handling (simulated via loadSourcesJsonForLesson with mocked fetch)
test('F05', 'sources.json bị lỗi cú pháp', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{ bad json' });
  const r = await renderer.loadSourcesJsonForLesson('content/lao/test.md');
  globalThis.fetch = origFetch;
  assert.equal(r.status, 'invalid');
  assert.equal(r.data, null);
  assert.ok(r.error.includes('sources.json'));
  return 'Bắt lỗi JSON an toàn, trả status=invalid không crash';
});

// 6. Multi-paragraph callout with blank lines & nested list
test('F06', 'Callout nhiều đoạn & danh sách lồng', () => {
  const md = '> [!LS] Câu hỏi\n> Đoạn 1\n>\n> - Mục A\n>   - Mục A1\n> - Mục B';
  const res = renderer.parseMedicalMarkdown(md);
  assert.ok(res.html.includes('<ul>') && res.html.includes('Mục A1'));
  assert.ok(!res.html.includes('[!LS]'));
  return 'Bảo toàn đoạn trống và nested list trong callout';
});

// 7. Two consecutive callouts without blank line separation
test('F07', 'Hai callout liên tiếp', () => {
  const md = '> [!LS] Khung 1\n> Nội dung 1\n> [!ANSWER] Khung 2\n> Nội dung 2';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal(res.stats.ls, 1);
  assert.equal(res.stats.answer, 1);
  return 'Tách đúng 2 callout liên tiếp, không gộp nhầm';
});

// 8. Details inside callout (zero double dropdown, zero <p><details>)
test('F08', 'Details bên trong callout', () => {
  const md = '> [!VIGNETTE]\n> **Bệnh án A**\n>\n> <details>\n> <summary>Mở bệnh án</summary>\n>\n> Nội dung **quan trọng**\n>\n> </details>';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal((res.html.match(/<details/g) || []).length, 1, 'No double dropdown');
  assert.ok(!res.html.includes('<p><details'));
  assert.ok(res.html.includes('<strong>quan trọng</strong>'));
  return '1 <details> duy nhất, Markdown lồng render chuẩn';
});

// 9. Table inside details
await test('F09', 'Bảng bên trong details', () => {
  const md = '<details>\n<summary>Mở bảng</summary>\n\n| Cột 1 | Cột 2 |\n|---|---|\n| A | B |\n\n</details>';
  const res = renderer.parseMedicalMarkdown(md);
  assert.ok(res.html.includes('<div class="med-table-wrap"'));
  assert.ok(res.html.includes('>A</td>'));
  return 'Bảng render chuẩn với scroll wrapper bên trong <details>';
});

// 10. Medical Unicode & comparison operators
test('F10', 'Ký hiệu y khoa Unicode & dấu so sánh', () => {
  const md = 'Xét nghiệm: β-hCG, SpO₂, 10⁹/L, 10⁴, ≥ 95%, ≤ 30°C, CD4 < 200, thở > 30, nhiệt −1,5.';
  const res = renderer.parseMedicalMarkdown(md);
  for (const tok of ['β-hCG', 'SpO₂', '10⁹/L', '10⁴', '≥ 95%', '≤ 30°C', '&lt; 200', '&gt; 30', '−1,5']) {
    assert.ok(res.html.includes(tok), `Missing ${tok}`);
  }
  return 'Bảo toàn đủ 9 ký hiệu y khoa NFC & escape < > an toàn';
});

// 11. Code block containing fake headings
test('F11', 'Code block chứa heading giả', () => {
  const md = '## 1. Mục thật\n\n```text\n## Heading giả trong code\n[A] ──► [B]\n```\n\n### 1.1. Mục con thật';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal(res.headings.length, 2, 'Fake heading inside code must be excluded');
  assert.ok(res.html.includes('med-code-block') && res.html.includes('──►'));
  assert.ok(!res.html.includes('```'));
  return '2 headings thật, loại bỏ heading giả trong code block';
});

// 12. IMAGE_PENDING placeholder
test('F12', 'IMAGE_PENDING placeholder', () => {
  const md = '> [!IMAGE_PENDING]\n> **Hình 3.1 — AFB**\n>\n> - File gốc: `BỆNH HỌC LAO.pdf`\n> - Trang PDF: p.033\n> - Asset ID: IMG-001';
  const res = renderer.parseMedicalMarkdown(md);
  assert.equal(res.stats.imagePending, 1);
  assert.ok(res.html.includes('IMG-001') && !res.html.includes('<img '));
  return 'Placeholder gọn có Asset ID, 0 thẻ <img> hỏng';
});

// 13. NEEDS_REVIEW warning with severity from JSON
test('F13', 'NEEDS_REVIEW kèm mức độ từ JSON', () => {
  const md = '> [!NEEDS_REVIEW]\n> **Kiểm tra bảng**\n>\n> Nội dung nghi ngờ';
  const res = renderer.parseMedicalMarkdown(md, {
    sourcesData: { review_items: [{ review_id: 'REV-05', severity: 'high' }] },
  });
  assert.equal(res.stats.needsReview, 1);
  assert.ok(res.html.includes('REV-05') && res.html.includes('Mức độ cao'));
  return 'Hiển thị REV-05 và nhãn Mức độ cao từ sources.json';
});

// 14. Internal link §x.y resolution
test('F14', 'Liên kết nội bộ §x.y', () => {
  const md = 'Xem lại §3.1.\n\n### 3.1. Soi trực tiếp AFB\n\nNội dung.';
  const res = renderer.parseMedicalMarkdown(md);
  assert.ok(res.html.includes('href="#3-1-soi-truc-tiep-afb"'));
  return '§3.1 ánh xạ chính xác sang #3-1-soi-truc-tiep-afb';
});

// 15. Security sanitization (XSS / unsafe HTML / javascript: URL)
test('F15', 'Bảo mật HTML không an toàn & javascript: URL', () => {
  const md = '<script>alert(1)</script>\n<iframe src="https://evil.com"></iframe>\n[Click](javascript:alert(1))\n<img src=x onerror=alert(1)>';
  const res = renderer.parseMedicalMarkdown(md);
  assert.ok(!res.html.includes('<script>'));
  assert.ok(!res.html.includes('<iframe'));
  assert.ok(!res.html.includes('javascript:'));
  assert.ok(!res.html.includes('<img src=x'));
  return 'Chặn hoàn toàn script, iframe, javascript: và onerror';
});

// 16. A02-C Real Integration Fixture (>23,000 words + sources.json)
test('F16', 'Integration Fixture A02-C thực tế (23.000+ từ)', () => {
  const md = fs.readFileSync('Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.md', 'utf8');
  const srcJson = JSON.parse(fs.readFileSync('Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.sources.json', 'utf8'));
  const res = renderer.parseMedicalMarkdown(md, { sourcesData: srcJson });
  const h24 = res.headings.filter((h) => h.depth >= 2 && h.depth <= 4).length;
  assert.equal(h24, 48, `Expected 48 H2-H4 headings, got ${h24}`);
  assert.equal(res.stats.tables, 9, `Expected 9 tables, got ${res.stats.tables}`);
  assert.equal(res.stats.codeBlocks, 2, `Expected 2 flowcharts, got ${res.stats.codeBlocks}`);
  assert.equal(res.stats.imagePending, 5, `Expected 5 IMAGE_PENDING, got ${res.stats.imagePending}`);
  assert.equal(res.stats.needsReview, 7, `Expected 7 NEEDS_REVIEW, got ${res.stats.needsReview}`);
  assert.ok(!res.html.includes('lesson_id:'), 'Frontmatter hidden');
  assert.ok(!res.html.includes('<p><details'), 'No invalid <p><details>');
  assert.ok(!res.html.includes('```'), 'No raw fenced backticks');
  assert.ok(!res.html.includes('[!NEEDS_REVIEW]') && !res.html.includes('[!IMAGE_PENDING]'), 'No raw callout tags');
  return `parse=${res.parseMs}ms | H2-H4=${h24}, tables=${res.stats.tables}, flowcharts=${res.stats.codeBlocks}, IMG=${res.stats.imagePending}, REV=${res.stats.needsReview}`;
});

// 17. Editor round-trip protection (Edit 1 paragraph -> Save -> Reload -> zero data loss)
test('F17', 'Editor Round-Trip Protection trên A02-C', () => {
  const origMd = fs.readFileSync('Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.md', 'utf8');
  const protectedObj = protectSpecialBlocks(origMd);
  assert.ok(protectedObj.frontmatter.includes('lesson_id: xet-nghiem-lao-va-lao-khang-thuoc'));
  assert.equal(protectedObj.protectedBlocks.length, 17, 'All 17 <details> blocks protected');
  // Simulate editing 1 prose paragraph
  const editedBody = protectedObj.bodyForEditor.replace(
    'có giá trị chẩn đoán cao nhất',
    'có giá trị chẩn đoán cao nhất (đã kiểm thử chỉnh sửa)'
  );
  const restored = restoreSpecialBlocks(editedBody, protectedObj);
  assert.ok(restored.includes('lesson_id: xet-nghiem-lao-va-lao-khang-thuoc'), 'YAML preserved');
  assert.ok(restored.includes('(đã kiểm thử chỉnh sửa)'), 'Edit preserved');
  assert.equal((restored.match(/<details>/g) || []).length, 17, 'All 17 <details> preserved');
  assert.equal((restored.match(/<\/details>/g) || []).length, 17, 'All 17 </details> preserved');
  assert.equal((restored.match(/> \[!NEEDS_REVIEW\]/g) || []).length, 7, 'All 7 NEEDS_REVIEW preserved');
  assert.equal((restored.match(/> \[!IMAGE_PENDING\]/g) || []).length, 5, 'All 5 IMAGE_PENDING preserved');
  return '100% lossless: YAML + 17 <details> + 7 NEEDS_REVIEW + 5 IMAGE_PENDING bảo toàn nguyên vẹn';
});

// Wait for async F05 if needed
await new Promise((r) => setTimeout(r, 50));
const failed = results.filter((r) => r.status === 'FAIL');
console.log(`\nA03-A Suite Summary: ${results.length - failed.length}/${results.length} PASS (${failed.length} FAIL)`);
if (failed.length > 0) process.exit(1);
