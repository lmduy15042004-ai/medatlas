/* ==========================================================================
   Med Atlas — Client-Side Hybrid Search Engine & Intelligent Query Router
   Zero-token, diacritic-insensitive, Damerau-typo-tolerant, IDF + bigram
   reranking, VI-EN medical synonyms. See ADR-0003.
   ========================================================================== */
(function (global) {
  'use strict';

  const MEDICAL_SYNONYMS = {
    vrt: ['viem ruot thua', 'appendicitis', 'ruot thua'],
    appendicitis: ['viem ruot thua', 'vrt'],
    hcp: ['ho chau phai', 'rlq'],
    lrc: ['long ruot cap', 'long ruot', 'intussusception'],
    intussusception: ['long ruot', 'long ruot cap'],
    ptns: ['phau thuat noi soi', 'noi soi', 'laparoscopy'],
    bk: ['vi khuan lao', 'afb', 'mycobacterium tuberculosis'],
    tb: ['lao', 'vi khuan lao', 'tuberculosis'],
    afb: ['vi khuan lao', 'soi dom', 'nhuom ziehl neelsen'],
    mdr: ['lao da khang', 'lao khang thuoc', 'rifampicin'],
    xpert: ['genexpert', 'mtb rif', 'pcr lao'],
    hirschsprung: ['phinh dai trang bam sinh', 'vo hach dai trang', 'megacolon'],
    pas: ['samuel', 'alvarado', 'thang diem'],
    alvarado: ['thang diem', 'viem ruot thua', 'pas'],
    mcburney: ['ho chau phai', 'an dau hcp', 'viem ruot thua'],
    vpm: ['viem phuc mac', 'peritonitis'],
    ct: ['chup cat lop', 'ct scan'],
    sa: ['sieu am', 'ultrasound'],
    bc: ['bach cau', 'wbc'],
    xoan: ['xoan tinh hoan', 'hoi chung biu cap', 'testicular torsion'],
    biu: ['hoi chung biu cap', 'xoan tinh hoan', 'viem mao tinh'],
    nieu: ['duong tiet nieu', 'than u nuoc', 'trao nguoc bang quang nieu quan'],
    tth: ['tac duong tieu hoa', 'tac ruot so sinh', 'teo ruot'],
  };

  // Stop words excluded from content matching so generic Vietnamese connectors
  // do not inflate irrelevant books into false cross-subject matches.
  const STOP_WORDS = new Set([
    'va', 'la', 'cua', 'co', 'cac', 'nhung', 'mot', 'cho', 'voi', 'trong',
    'khi', 'thi', 'ma', 'do', 'tu', 'duoc', 'khong', 'nhu', 'nay', 'den',
    'sau', 'truoc', 'vao', 'neu', 'hay', 'hoac', 'bi', 'boi', 'theo', 'tren',
    'duoi', 'tai', 'se', 'da', 'dang', 'lam', 'sao', 'the', 'nao', 'rat',
    'can', 'nen', 'gi', 'ai', 'bang', 've', 'de', 'nhieu', 'it',
    // Question / synthesis connectors
    'phan', 'biet', 'so', 'sanh', 'khac', 'nhau', 'giua', 'tiep', 'xu', 'tri',
    'tong', 'hop', 'chon', 'lua', 'vi', 'tai', 'o', 'em', 'tre', 'benh',
    'nhan', 'cach', 'huong', 'dan',
  ]);

  const QUESTION_SYNTHESIS_CUES = [
    'phan biet', 'so sanh', 'khac nhau', 'khac gi', 'tiep can',
    'xu tri', 'khi nao', 'vi sao', 'tai sao', 'co che', 'tong hop',
    'phac do', 'chon lua', 'lam sao', 'nhu the nao',
  ];

  function normalizeVi(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/-/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(normStr, { removeStop = false } = {}) {
    const raw = normStr ? normStr.split(' ').filter(t => t.length >= 2) : [];
    if (!removeStop) return raw;
    const filtered = raw.filter(t => !STOP_WORDS.has(t));
    return filtered.length ? filtered : raw;
  }

  function buildBigrams(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      out.push(`${tokens[i]} ${tokens[i + 1]}`);
    }
    return out;
  }

  /**
   * Fast check for Damerau-Levenshtein distance <= 1
   * (1 insertion, 1 deletion, 1 substitution, or 1 adjacent swap like thau <-> thua).
   */
  function isTypoMatch(a, b) {
    if (a === b) return true;
    const al = a.length;
    const bl = b.length;
    if (Math.abs(al - bl) > 1) return false;

    if (al === bl) {
      let diffIdx = -1;
      let diffs = 0;
      for (let i = 0; i < al; i++) {
        if (a[i] !== b[i]) {
          diffs++;
          if (diffIdx === -1) diffIdx = i;
          else if (diffs === 2 && i === diffIdx + 1 && a[diffIdx] === b[i] && a[i] === b[diffIdx]) {
            // Single adjacent transposition — check remainder matches
            continue;
          } else {
            return false;
          }
        }
      }
      return diffs <= 2;
    }

    // Length differs by 1: check single insertion/deletion
    const longer = al > bl ? a : b;
    const shorter = al > bl ? b : a;
    let i = 0, j = 0, skipped = false;
    while (i < longer.length && j < shorter.length) {
      if (longer[i] === shorter[j]) {
        i++; j++;
      } else {
        if (skipped) return false;
        skipped = true;
        i++;
      }
    }
    return true;
  }

  function expandQueryTokens(contentTokens) {
    const expanded = new Set(contentTokens);
    contentTokens.forEach(tok => {
      const syns = MEDICAL_SYNONYMS[tok];
      if (syns) {
        syns.forEach(phrase => {
          tokenize(normalizeVi(phrase), { removeStop: true }).forEach(st => expanded.add(st));
        });
      }
    });
    return Array.from(expanded);
  }

  /**
   * Extract indexed passages from Markdown using the EXACT same block order
   * as app.js parseMarkdown() so every passage maps deterministically to data-pid="p-N".
   */
  function extractPassagesFromMarkdown(md, book, lesson) {
    const rawStr = String(md || '').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '');
    const lines = rawStr.split('\n');
    const passages = [];
    let i = 0;
    let pid = 0;
    let currentH2 = '';
    let currentH3 = '';

    const pushPassage = (rawText, kind) => {
      const plain = String(rawText || '')
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[*_`>#|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const id = `p-${pid++}`;
      if (!plain) return;
      const headingPath = [currentH2, currentH3].filter(Boolean).join(' › ');
      const normText = normalizeVi(plain);
      const normHeading = normalizeVi(headingPath);
      const words = normText ? normText.split(' ').filter(Boolean) : [];
      const uniqueWords = Array.from(new Set(words));
      const wordSet = new Set(uniqueWords);
      const headWordSet = new Set(normHeading ? normHeading.split(' ').filter(Boolean) : []);
      passages.push({
        paragraphId: id,
        bookId: book.id,
        bookTitle: book.title,
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        headingPath,
        kind,
        text: plain,
        normText,
        normHeading,
        wordCount: words.length,
        uniqueWords,
        wordSet,
        headWordSet,
      });
    };

    while (i < lines.length) {
      const line = lines[i];

      const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})/);
      if (fenceMatch) {
        const fChar = fenceMatch[2][0];
        const fLen = fenceMatch[2].length;
        const codeLines = [];
        i++;
        while (i < lines.length && !new RegExp(`^\\s*${fChar}{${fLen},}\\s*$`).test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        pushPassage(codeLines.join(' '), 'code');
        continue;
      }

      const calloutMatch = line.match(/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]\s*(.*)$/i);
      if (calloutMatch) {
        const title = calloutMatch[2].trim();
        const bodyLines = [];
        i++;
        while (i < lines.length && lines[i].startsWith('>')) {
          if (/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]/i.test(lines[i])) break;
          bodyLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        pushPassage(`${title} ${bodyLines.join(' ')}`, 'callout');
        continue;
      }

      const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
      if (hMatch) {
        const depth = hMatch[1].length;
        const rawTitle = hMatch[2].trim();
        if (depth === 2) { currentH2 = rawTitle; currentH3 = ''; }
        else if (depth === 3) { currentH3 = rawTitle; }
        pushPassage(rawTitle, `h${depth}`);
        i++;
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
        const tableLines = [line];
        i += 2;
        while (i < lines.length && lines[i].includes('|')) {
          tableLines.push(lines[i]);
          i++;
        }
        pushPassage(tableLines.join(' · '), 'table');
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const listLines = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          listLines.push(lines[i].replace(/^\s*[-*]\s+/, ''));
          i++;
        }
        pushPassage(listLines.join(' • '), 'list');
        continue;
      }

      if (line.trim() === '') { i++; continue; }
      pushPassage(line, 'p');
      i++;
    }

    return passages;
  }

  class HybridSearchEngine {
    constructor() {
      this.subjects = [];
      this.passages = [];
      this.indexedLessons = new Set();
      this.isIndexing = false;
      this._indexPromise = null;
      this._queryCache = new Map();
      this._dfMap = new Map();
      this._idfDirty = true;
    }

    setCatalog(subjects) {
      this.subjects = Array.isArray(subjects) ? subjects : [];
      this._queryCache.clear();
    }

    _rebuildIdf() {
      this._dfMap.clear();
      for (const p of this.passages) {
        for (const w of p.uniqueWords) {
          this._dfMap.set(w, (this._dfMap.get(w) || 0) + 1);
        }
      }
      this._idfDirty = false;
    }

    _idf(tok) {
      if (this._idfDirty) this._rebuildIdf();
      const N = Math.max(1, this.passages.length);
      const df = this._dfMap.get(tok) || 0;
      // Smooth BM25-style IDF bounded between ~0.55 (very common) and ~2.2 (rare medical term)
      const raw = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      return Math.max(0.45, Math.min(2.2, raw * 0.48 + 0.4));
    }

    async ensureIndexed() {
      if (this._indexPromise) return this._indexPromise;
      this.isIndexing = true;
      this._indexPromise = (async () => {
        const tasks = [];
        for (const book of this.subjects) {
          for (const lesson of (book.lessons || [])) {
            const key = `${book.id}:${lesson.id}`;
            if (this.indexedLessons.has(key)) continue;
            tasks.push(this._indexLesson(book, lesson, key));
          }
        }
        await Promise.allSettled(tasks);
        this.isIndexing = false;
        this._idfDirty = true;
        return this.passages.length;
      })();
      return this._indexPromise;
    }

    async _indexLesson(book, lesson, key) {
      try {
        const draftKey = `med-atlas-draft:${book.id}:${lesson.id}`;
        let md = localStorage.getItem(draftKey);
        if (md === null && typeof window !== 'undefined' && window.MedAtlasLessonRegistry?.getLesson) {
          const localRec = window.MedAtlasLessonRegistry.getLesson(book.id, lesson.id);
          if (localRec && typeof localRec.markdown === 'string') md = localRec.markdown;
        }
        if (md === null) {
          if (!lesson.file || String(lesson.file).startsWith('local://')) return;
          const res = await fetch(lesson.file);
          if (!res.ok) return;
          md = await res.text();
        }
        const extracted = extractPassagesFromMarkdown(md, book, lesson);
        this.passages.push(...extracted);
        this.indexedLessons.add(key);
        this._idfDirty = true;
      } catch (_) {
        // Ignore single lesson load errors gracefully
      }
    }

    reindexLesson(book, lesson, md) {
      const key = `${book.id}:${lesson.id}`;
      this.passages = this.passages.filter(p => !(p.bookId === book.id && p.lessonId === lesson.id));
      this.passages.push(...extractPassagesFromMarkdown(md, book, lesson));
      this.indexedLessons.add(key);
      this._idfDirty = true;
      this._queryCache.clear();
    }

    scoreText(normText, wordSet, uniqueWords, wordCount, queryNorm, contentTokens, expandedTokens, contentBigrams) {
      if (!normText || !queryNorm) return { score: 0, matchedCount: 0, coverage: 0, synMatched: 0, bigramHits: 0 };
      let score = 0;

      // Exact phrase match bonus (only meaningful for phrases >= 4 chars)
      if (queryNorm.length >= 4 && normText.includes(queryNorm)) {
        score += 36 + Math.min(20, queryNorm.length);
      }

      // IDF-weighted exact & Damerau-typo matching
      let matchedCount = 0;
      let idfMatched = 0;
      let idfTotal = 0;
      for (const tok of contentTokens) {
        const w = this._idf(tok);
        idfTotal += w;
        if (wordSet.has(tok)) {
          matchedCount++;
          idfMatched += w;
          score += 12 * w;
        } else if (tok.length >= 4 && !/^\d+$/.test(tok)) {
          const fuzzyHit = uniqueWords.some(
            uw => uw.length >= 4 && isTypoMatch(uw, tok)
          );
          if (fuzzyHit) {
            matchedCount += 0.85;
            idfMatched += w * 0.85;
            score += 9 * w;
          }
        }
      }

      // Bigram adjacency bonus — distinguishes "long ruot" / "duong kinh" from scattered words
      let bigramHits = 0;
      for (const bg of contentBigrams) {
        if (normText.includes(bg)) bigramHits++;
      }
      score += Math.min(34, bigramHits * 11);

      // IDF-weighted coverage bonus
      const coverage = idfTotal > 0 ? idfMatched / idfTotal : 0;
      score += coverage * 28;

      // Synonym expansion bonus (whole-word matching only)
      let synMatched = 0;
      for (const tok of expandedTokens) {
        if (!contentTokens.includes(tok) && wordSet.has(tok)) {
          synMatched++;
        }
      }
      score += Math.min(20, synMatched * 5);

      // Mild length normalization so long vignettes don't dominate on coincidental words
      if (wordCount > 55) {
        const penalty = 1 / (1 + (wordCount - 55) / 220);
        score *= penalty;
      }

      return { score, matchedCount, coverage, synMatched, bigramHits };
    }

    makeSnippet(text, queryNorm, contentTokens, contentBigrams) {
      if (!text) return '';
      if (text.length <= 150) return text;
      const lower = normalizeVi(text);
      let idx = lower.indexOf(queryNorm);
      if (idx < 0 && contentBigrams.length) {
        for (const bg of contentBigrams) {
          const bIdx = lower.indexOf(bg);
          if (bIdx >= 0) { idx = bIdx; break; }
        }
      }
      if (idx < 0 && contentTokens.length) {
        // Jump to the rarest matched content token
        const sorted = [...contentTokens].sort((a, b) => this._idf(b) - this._idf(a));
        for (const t of sorted) {
          const tIdx = lower.indexOf(t);
          if (tIdx >= 0) { idx = tIdx; break; }
        }
      }
      if (idx < 0) return text.slice(0, 148) + '…';
      const start = Math.max(0, idx - 42);
      const end = Math.min(text.length, start + 150);
      return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
    }

    search(rawQuery, { mode = 'AUTO', limit = 8 } = {}) {
      const q = String(rawQuery || '').trim();
      const queryNorm = normalizeVi(q);
      if (!queryNorm) {
        return { query: q, queryType: null, confidence: 0, results: [], relatedBooks: [], relatedLessons: [] };
      }

      const cacheKey = `${mode}::${queryNorm}`;
      if (this._queryCache.has(cacheKey)) return this._queryCache.get(cacheKey);

      const rawTokens = tokenize(queryNorm);
      const contentTokens = tokenize(queryNorm, { removeStop: true });
      const contentBigrams = buildBigrams(contentTokens);
      const expandedTokens = expandQueryTokens(contentTokens);
      const contentTokenSet = new Set(contentTokens);
      const expandedOnlyCount = expandedTokens.filter(t => !contentTokenSet.has(t)).length;

      // 1. Direct Subject & Lesson matches (TYPE_A candidates)
      const directHits = [];
      for (const book of this.subjects) {
        const bNorm = normalizeVi(`${book.title} ${book.code || ''}`);
        const bWords = bNorm.split(' ').filter(Boolean);
        const bWordSet = new Set(bWords);
        const bScoreRes = this.scoreText(
          bNorm, bWordSet, Array.from(bWordSet), bWords.length,
          queryNorm, contentTokens, expandedTokens, contentBigrams
        );
        const exactBook = bNorm === queryNorm || normalizeVi(book.title) === queryNorm || normalizeVi(book.code) === queryNorm;
        if (exactBook || (bScoreRes.score >= 30 && bScoreRes.matchedCount >= 1)) {
          directHits.push({
            kind: 'book',
            score: bScoreRes.score + (exactBook ? 55 : 0),
            coverage: exactBook ? 1 : bScoreRes.coverage,
            bookId: book.id,
            bookTitle: book.title,
            lessonId: book.lessons?.[0]?.id || null,
            lessonTitle: book.lessons?.[0]?.title || book.title,
            headingPath: book.category || 'Môn học',
            paragraphId: null,
            snippet: book.description || '',
          });
        }

        for (const lesson of (book.lessons || [])) {
          const lNorm = normalizeVi(lesson.title);
          const lWords = lNorm.split(' ').filter(Boolean);
          const lUnique = Array.from(new Set(lWords));
          const lWordSet = new Set(lUnique);
          const lScoreRes = this.scoreText(
            lNorm, lWordSet, lUnique, lWords.length,
            queryNorm, contentTokens, expandedTokens, contentBigrams
          );
          const exactLesson = lNorm === queryNorm || (queryNorm.length >= 6 && lNorm.includes(queryNorm));
          if (exactLesson || (lScoreRes.score >= 32 && lScoreRes.coverage >= 0.5)) {
            directHits.push({
              kind: 'lesson',
              score: lScoreRes.score + (exactLesson ? 45 : 12),
              coverage: exactLesson ? 1 : lScoreRes.coverage,
              bookId: book.id,
              bookTitle: book.title,
              lessonId: lesson.id,
              lessonTitle: lesson.title,
              headingPath: 'Bài học',
              paragraphId: null,
              snippet: `Mở bài "${lesson.title}" trong ${book.title}`,
              exactLesson,
            });
          }
        }
      }

      // Precompute normalized lesson title sets for parent-context passage scoring
      const lessonMetaMap = new Map();
      for (const book of this.subjects) {
        for (const lesson of (book.lessons || [])) {
          const lNorm = normalizeVi(lesson.title);
          const lWords = Array.from(new Set(lNorm.split(' ').filter(Boolean)));
          lessonMetaMap.set(`${book.id}:${lesson.id}`, {
            norm: lNorm,
            uniqueWords: lWords,
            wordSet: new Set(lWords),
          });
        }
      }

      // 2. Passage matches (TYPE_B candidates)
      const passageHits = [];
      for (const p of this.passages) {
        const bodyRes = this.scoreText(
          p.normText, p.wordSet, p.uniqueWords, p.wordCount,
          queryNorm, contentTokens, expandedTokens, contentBigrams
        );
        const headRes = p.normHeading
          ? this.scoreText(
              p.normHeading, p.headWordSet, Array.from(p.headWordSet), p.headWordSet.size,
              queryNorm, contentTokens, expandedTokens, contentBigrams
            )
          : { score: 0, matchedCount: 0, coverage: 0, synMatched: 0, bigramHits: 0 };

        // Count query tokens matched specifically inside this passage beyond its lesson title
        const lMeta = lessonMetaMap.get(`${p.bookId}:${p.lessonId}`);
        let specificBodyMatch = 0;
        let specificBodyIdf = 0;
        let lessonContextMatch = 0;
        if (lMeta && (bodyRes.matchedCount > 0 || headRes.matchedCount > 0)) {
          for (const tok of contentTokens) {
            const inLesson = lMeta.wordSet.has(tok)
              || (tok.length >= 4 && !/^\d+$/.test(tok) && lMeta.uniqueWords.some(uw => uw.length >= 4 && isTypoMatch(uw, tok)));
            const inPassage = p.wordSet.has(tok) || p.headWordSet.has(tok)
              || (tok.length >= 4 && !/^\d+$/.test(tok) && p.uniqueWords.some(uw => uw.length >= 4 && isTypoMatch(uw, tok)));
            if (inLesson) {
              lessonContextMatch++;
            } else if (inPassage) {
              specificBodyMatch++;
              specificBodyIdf += this._idf(tok);
            }
          }
        }

        const hasParentGuidedMatch = specificBodyMatch > 0 && lessonContextMatch > 0 && specificBodyIdf >= 1.1;

        // Require at least 1.5 content hits (or 1 when short query, or parent-guided specific term)
        const minHits = contentTokens.length >= 2 ? 1.5 : 1;
        const effectiveHits = bodyRes.matchedCount + headRes.matchedCount * 0.5
          + (bodyRes.synMatched >= 2 ? 1 : (expandedOnlyCount > 0 && bodyRes.synMatched >= 1 ? 0.8 : 0))
          + (hasParentGuidedMatch ? lessonContextMatch : 0);
        if (effectiveHits < minHits && !p.normText.includes(queryNorm)) continue;

        let total = bodyRes.score + headRes.score * 0.45;
        if (hasParentGuidedMatch) {
          // Boost focused passages inside the matching lesson that contain the extra query term
          total += 22 + lessonContextMatch * 10 + specificBodyIdf * 14;
        }
        const effectiveCoverage = hasParentGuidedMatch
          ? Math.max(bodyRes.coverage, headRes.coverage, (specificBodyMatch + lessonContextMatch) / Math.max(1, contentTokens.length))
          : Math.max(bodyRes.coverage, headRes.coverage);

        if (total >= 26) {
          passageHits.push({
            kind: 'passage',
            score: total,
            matchedCount: bodyRes.matchedCount + headRes.matchedCount * 0.5 + (hasParentGuidedMatch ? lessonContextMatch : 0),
            coverage: effectiveCoverage,
            synMatched: bodyRes.synMatched,
            hasParentGuidedMatch,
            bookId: p.bookId,
            bookTitle: p.bookTitle,
            lessonId: p.lessonId,
            lessonTitle: p.lessonTitle,
            headingPath: p.headingPath || p.lessonTitle,
            paragraphId: p.paragraphId,
            snippet: this.makeSnippet(p.text, queryNorm, contentTokens, contentBigrams),
          });
        }
      }

      directHits.sort((a, b) => b.score - a.score);
      passageHits.sort((a, b) => b.score - a.score);
      const combined = [...directHits, ...passageHits].sort((a, b) => b.score - a.score);
      const topResults = combined.slice(0, limit);

      const best = combined[0] || null;
      const bestDirect = directHits[0] || null;
      const bestPassage = passageHits[0] || null;

      // Aggregate per-book best score & coverage so coincidental hits in another book
      // do not falsely promote a single-subject query into cross-subject (TYPE_D).
      const bookBestScore = new Map();
      const bookBestCoverage = new Map();
      for (const hit of combined) {
        if (hit.score > (bookBestScore.get(hit.bookId) || 0)) {
          bookBestScore.set(hit.bookId, hit.score);
        }
        if ((hit.coverage || 0) > (bookBestCoverage.get(hit.bookId) || 0)) {
          bookBestCoverage.set(hit.bookId, hit.coverage || 0);
        }
      }

      const distinctBooks = [];
      const topScore = best ? best.score : 0;
      const minCrossBookScore = Math.max(44, topScore * 0.68);
      const sortedBooksByScore = Array.from(bookBestScore.entries()).sort((a, b) => b[1] - a[1]);

      for (const [bid, sc] of sortedBooksByScore) {
        const cov = bookBestCoverage.get(bid) || 0;
        if (distinctBooks.length === 0 || (sc >= minCrossBookScore && cov >= 0.45)) {
          distinctBooks.push(bid);
        }
      }

      const distinctLessons = [];
      for (const hit of combined.slice(0, 12)) {
        const lKey = `${hit.bookId}:${hit.lessonId}`;
        if (hit.lessonId && hit.score >= Math.max(30, topScore * 0.45) && !distinctLessons.includes(lKey)) {
          distinctLessons.push(lKey);
        }
      }

      // Detect distinct subjects explicitly mentioned in query (for Type D synthesis routing)
      const explicitBooksInQuery = [];
      for (const book of this.subjects) {
        const tNorm = normalizeVi(book.title);
        const lessonHits = (book.lessons || []).filter(l => {
          const lt = tokenize(normalizeVi(l.title), { removeStop: true });
          const overlap = lt.filter(tok => contentTokenSet.has(tok)).length;
          return lt.length >= 2 && overlap / lt.length >= 0.65;
        });
        const titleMatched = tNorm.length >= 3 && queryNorm.includes(tNorm);
        if ((titleMatched || lessonHits.length > 0) && !explicitBooksInQuery.includes(book.id)) {
          explicitBooksInQuery.push(book.id);
        }
      }

      const hasSynthesisCue = QUESTION_SYNTHESIS_CUES.some(cue => queryNorm.includes(cue));
      const isLongQuestion = rawTokens.length >= 6 && (q.includes('?') || hasSynthesisCue);
      const isExactDirectTitle = Boolean(bestDirect && bestDirect.exactLesson);

      let queryType = 'TYPE_B';
      let confidence = best ? Math.min(1, best.score / 75) : 0;

      if (mode === 'ASK') {
        const multiBookCount = new Set([...distinctBooks, ...explicitBooksInQuery]).size;
        queryType = multiBookCount >= 2 ? 'TYPE_D' : 'TYPE_C';
      } else if (mode === 'SEARCH') {
        queryType = (bestDirect && (!bestPassage || bestDirect.score >= bestPassage.score)) ? 'TYPE_A' : 'TYPE_B';
      } else {
        // AUTO Intelligent Routing
        if (isExactDirectTitle && !hasSynthesisCue && !q.includes('?')) {
          queryType = 'TYPE_A';
        } else if (hasSynthesisCue || isLongQuestion) {
          const crossBooks = explicitBooksInQuery.length >= 2 ? explicitBooksInQuery : distinctBooks;
          queryType = crossBooks.length >= 2 ? 'TYPE_D' : 'TYPE_C';
        } else if (q.includes('?') && distinctLessons.length >= 2 && (!bestPassage || bestPassage.score < 62)) {
          queryType = distinctBooks.length >= 2 ? 'TYPE_D' : 'TYPE_C';
        } else if (bestDirect && bestDirect.score >= 52 && (!bestPassage || bestDirect.score >= bestPassage.score + 8)) {
          queryType = 'TYPE_A';
        } else if (bestPassage && bestPassage.score >= 28) {
          queryType = 'TYPE_B';
        } else if (bestDirect && bestDirect.score >= 30) {
          queryType = 'TYPE_A';
        } else {
          queryType = q.includes('?') ? 'TYPE_C' : 'LOW_CONFIDENCE';
        }
      }

      const relatedBooks = (queryType === 'TYPE_D' && explicitBooksInQuery.length >= 2)
        ? explicitBooksInQuery
        : distinctBooks;

      const out = {
        query: q,
        queryNorm,
        queryType,
        confidence,
        results: topResults,
        bestResult: best,
        relatedBooks,
        relatedLessons: distinctLessons,
      };
      this._queryCache.set(cacheKey, out);
      return out;
    }

    findSimilarInquiries(rawQuery, inquiries) {
      const qTokens = tokenize(normalizeVi(rawQuery), { removeStop: true });
      if (qTokens.length < 2 || !inquiries?.length) return [];
      const qSet = new Set(qTokens);
      const matches = [];
      for (const inq of inquiries) {
        const iTokens = tokenize(normalizeVi(inq.questionText), { removeStop: true });
        if (!iTokens.length) continue;
        const iSet = new Set(iTokens);
        let inter = 0;
        qSet.forEach(t => { if (iSet.has(t)) inter++; });
        const union = new Set([...qSet, ...iSet]).size;
        const sim = union ? inter / union : 0;
        if (sim >= 0.42) matches.push({ inquiry: inq, similarity: sim });
      }
      return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 3);
    }
  }

  global.MedAtlasSearch = new HybridSearchEngine();
  global.MedAtlasSearchUtils = { normalizeVi, extractPassagesFromMarkdown };
})(window);
