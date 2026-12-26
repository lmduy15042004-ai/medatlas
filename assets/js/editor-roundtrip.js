/**
 * Med Atlas Hub — Lossless Markdown Round-Trip Protector for Word Editor (A03-A Phase 9)
 * Preserves YAML frontmatter and <details>...</details> blocks (including quoted ones
 * inside callouts) across WYSIWYG TipTap Edit -> Save -> Reload cycles.
 */

export function extractFrontmatterRaw(md) {
  const hasCRLF = /\r\n/.test(String(md || ''));
  const normalized = String(md || '').replace(/\r\n?/g, '\n').normalize('NFC');
  const m = normalized.match(/^---\n[\s\S]*?\n---(?:\n|$)/);
  if (!m) return { frontmatter: '', body: normalized, hasCRLF };
  return { frontmatter: m[0], body: normalized.slice(m[0].length), hasCRLF };
}

/**
 * Replace <details>...</details> blocks (handling both plain and `> ` quoted lines)
 * with lossless marker tokens so TipTap/ProseMirror cannot strip or mangle them.
 */
export function protectSpecialBlocks(md) {
  const { frontmatter, body, hasCRLF } = extractFrontmatterRaw(md);
  const lines = body.split('\n');
  const protectedBlocks = [];
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const openMatch = line.match(/^(>\s?)?<details(?:\s+[^>]*)?>/i);
    if (openMatch) {
      const quotePrefix = openMatch[1] || '';
      let depth = 1;
      const blockLines = [line];
      const remainder = line.slice(openMatch[0].length);
      if (/<\/details>/i.test(remainder)) depth = 0;
      i++;
      while (i < lines.length && depth > 0) {
        const cur = lines[i];
        blockLines.push(cur);
        if (/<details(?:\s+[^>]*)?>/i.test(cur)) depth++;
        if (/<\/details>/i.test(cur)) depth--;
        i++;
      }
      const idx = protectedBlocks.length;
      const rawBlock = blockLines.join('\n');
      protectedBlocks.push({ idx, quotePrefix, rawBlock });
      out.push(`${quotePrefix}MEDATLAS_PROTECTED_DETAILS_${idx}`);
      continue;
    }
    out.push(line);
    i++;
  }

  return {
    frontmatter,
    bodyForEditor: out.join('\n'),
    protectedBlocks,
    hasCRLF,
    leadingNewlines: (body.match(/^\n+/) || [''])[0],
  };
}

/**
 * Convert TipTap's fallback HTML <table>...</table> blocks back into clean GFM Markdown tables,
 * and unescape over-escaped citation/callout brackets (\[Nguồn ...\] -> [Nguồn ...]).
 */
export function normalizeTipTapMarkdown(md) {
  let out = String(md || '').replace(/\r\n?/g, '\n');

  // 1. Convert HTML <table ...>...</table> blocks serialized by tiptap-markdown into GFM pipe tables
  out = out.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tableHtml) => {
    const decodeEntities = (s) =>
      String(s || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'");

    const cellHtmlToMd = (cellInner) => {
      let s = String(cellInner || '').trim();
      // Convert paragraph breaks inside cells into <br>
      s = s.replace(/<\/p>\s*<p[^>]*>/gi, '<br>');
      s = s.replace(/<\/?p[^>]*>/gi, '');
      s = s.replace(/<br\s*\/?>/gi, '<br>');
      // Convert inline formatting back to Markdown
      s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
      s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');
      s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
      // Strip any remaining HTML tags except <br>
      s = s.replace(/<(?!br\s*\/?>)[^>]+>/gi, '');
      s = decodeEntities(s);
      // Escape literal pipe characters inside cell content and collapse newlines
      s = s.replace(/\n+/g, ' ').replace(/\|/g, '\\|').replace(/\s{2,}/g, ' ').trim();
      return s;
    };

    const rowMatches = Array.from(tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
    if (!rowMatches.length) return tableHtml;

    const rows = rowMatches.map((rm) => {
      const cells = Array.from(rm[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi));
      return cells.map((cm) => cellHtmlToMd(cm[1]));
    }).filter((r) => r.length > 0);

    if (!rows.length) return tableHtml;
    const colCount = Math.max(...rows.map((r) => r.length));
    const padRow = (r) => {
      const copy = r.slice();
      while (copy.length < colCount) copy.push('');
      return `| ${copy.join(' | ')} |`;
    };

    const header = padRow(rows[0]);
    const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
    const bodyRows = rows.slice(1).map(padRow);
    return `\n${[header, sep, ...bodyRows].join('\n')}\n`;
  });

  // 2. Unescape over-escaped citation brackets: \[Nguồn ...\] -> [Nguồn ...]
  out = out.replace(/\\\[(Nguồn\b[^\]\n]*)\\\]/gi, '[$1]');
  // Also handle cases where only opening or closing bracket was escaped around Nguồn
  out = out.replace(/\\\[(Nguồn\b[^\]\n]*)\]/gi, '[$1]');
  out = out.replace(/\[(Nguồn\b[^\]\n]*)\\\]/gi, '[$1]');

  // 3. Unescape callout tags if TipTap escaped them
  out = out.replace(/^(\s*>\s*)\\\[!(LS|ANSWER|LECTURER|VIGNETTE|IMAGE_PENDING|NEEDS_REVIEW)\\\]/gim, '$1[!$2]');

  // 4. Unescape section ref brackets like \[Câu hỏi vận dụng ...\]
  out = out.replace(/\\\[(Câu hỏi vận dụng[^\]\n]*)\\\]/gi, '[$1]');

  return out;
}

/**
 * Restore YAML frontmatter and all protected <details> blocks verbatim.
 */
export function restoreSpecialBlocks(editorMd, { frontmatter = '', protectedBlocks = [], hasCRLF = false, leadingNewlines = null, fromTipTap = false } = {}) {
  let result = String(editorMd || '').replace(/\r\n?/g, '\n').normalize('NFC');
  if (fromTipTap) {
    result = normalizeTipTapMarkdown(result);
  }
  for (const item of protectedBlocks) {
    const token = `MEDATLAS_PROTECTED_DETAILS_${item.idx}`;
    // Match the line containing the token (only horizontal spaces, never swallow following newlines)
    const re = new RegExp(`^(?:>[ \\t]?)?${token}[ \\t]*$`, 'm');
    if (re.test(result)) {
      result = result.replace(re, () => item.rawBlock);
    } else if (result.includes(token)) {
      result = result.replace(token, () => item.rawBlock);
    }
  }
  let full;
  if (frontmatter) {
    const prefix = leadingNewlines !== null ? leadingNewlines : '\n';
    full = `${frontmatter}${prefix}${result.replace(/^\n+/, '')}`;
  } else {
    full = result;
  }
  full = full.normalize('NFC');
  return hasCRLF ? full.replace(/\n/g, '\r\n') : full;
}
