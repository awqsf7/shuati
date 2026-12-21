// 1:1 port of ImportParser.kt (JSON, CSV, auto-detect, templates)
window.ImportParser = (() => {
  const JSON_TEMPLATE = `{
  "name": "我的自定义题库",
  "description": "按章节分类的高效刷题模板",
  "questions": [
    {
      "chapter": "第一章 基础概念",
      "question": "下列哪项是 JSON 题库中用来识别章节的字段？",
      "options": [
        "chapter（或 章节）",
        "color",
        "font",
        "size"
      ],
      "answer": "A",
      "explanation": "软件会自动识别 chapter、章节、section 等字段来自动划分章节。"
    },
    {
      "chapter": "第二章 进阶技巧",
      "question": "（多选）本软件支持哪些特色功能？",
      "options": [
        "自动按章节分组刷题",
        "标记「太简单了」一键斩题剔除",
        "错题自动收录与重练",
        "支持 JSON 和 CSV 本地导入"
      ],
      "answer": ["A", "B", "C", "D"],
      "explanation": "多选题的 answer 可以写成数组 [\\"A\\",\\"B\\"] 或字符串 \\"AB\\"。"
    }
  ]
}`;

  const CSV_TEMPLATE = `章节,题目,选项A,选项B,选项C,选项D,答案,解析,图片,解析图片
第一章 基础概念,CSV 题库如何划分章节？,填写第一列「章节」即可,无法划分,只能手动分,必须用空格,A,每一行填写所属章节名，导入后会自动合并同一章节的题目。,,
第一章 基础概念,判断题怎么录入？,正确,错误,,,A,只填选项A和选项B即可自动识别为判断题。,,
第二章 进阶技巧,（多选）多选题答案怎么写？,写 AB,写 A|B,写 A;B,以上都支持,D,支持 AB、A|B、A;B 或逗号分隔的字母组合。,images/q3.jpg,`;

  const ZIP_TEMPLATE_GUIDE = `ZIP 图文题库打包结构示例：

我的题库.zip
├── questions.json   （或 questions.csv）
└── images/
    ├── 01.jpg
    ├── 02.png
    └── exp_01.png

在 JSON 中给题目加上 image（或 images 数组）和 explanationImage 字段即可：
{
  "name": "病理图文题库",
  "questions": [
    {
      "chapter": "第一章 细胞损伤",
      "question": "如图所示，该切片最典型的病变是？",
      "image": "images/01.jpg",
      "options": ["脂肪变性", "玻璃样变", "淀粉样变", "黏液样变"],
      "answer": "A",
      "explanation": "可见肝细胞浆内大小不等的空泡。",
      "explanationImage": "images/exp_01.png"
    }
  ]
}

提示：
• 支持单图 "image": "images/01.jpg" 或多图 "images": ["images/01.jpg", "images/02.png"]
• 就算只写文件名 "01.jpg"，软件也会自动在压缩包里匹配到对应图片！`;

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
  }

  function firstNonBlank(...values) {
    for (const v of values) {
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
    return '';
  }

  function stripOptionPrefix(text) {
    const cleaned = String(text).replace(/^[A-Fa-f][.、:：)\s]+/, '').trim();
    return cleaned || String(text);
  }

  function parseAnswerToken(token, optionCount, out) {
    const cleaned = String(token).trim().toUpperCase();
    if (!cleaned) return;
    if (optionCount === 2) {
      if (['对', '正确', 'TRUE', 'T', '√', 'YES', '是'].includes(cleaned)) {
        out.add(0);
        return;
      }
      if (['错', '错误', 'FALSE', 'F', '×', 'NO', '否'].includes(cleaned)) {
        out.add(1);
        return;
      }
    }
    if (/^\d+$/.test(cleaned)) {
      const idx = parseInt(cleaned, 10);
      if (idx >= 0 && idx < optionCount) {
        out.add(idx);
        return;
      }
    }
    for (const ch of cleaned) {
      if (ch >= 'A' && ch <= 'F') {
        const idx = ch.charCodeAt(0) - 65;
        if (idx >= 0 && idx < optionCount) out.add(idx);
      }
    }
  }

  function parseAnswers(raw, optionCount) {
    const out = new Set();
    if (typeof raw === 'number' && Number.isInteger(raw)) {
      if (raw >= 0 && raw < optionCount) out.add(raw);
    } else if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'number' && Number.isInteger(item)) {
          if (item >= 0 && item < optionCount) out.add(item);
        } else if (item != null) {
          parseAnswerToken(item, optionCount, out);
        }
      }
    } else if (raw != null) {
      parseAnswerToken(raw, optionCount, out);
    }
    return Array.from(out).sort((a, b) => a - b);
  }

  function inferQuestionType(explicit, optionCount, answerCount) {
    const e = String(explicit || '').toLowerCase();
    if (e.includes('multi') || e.includes('多选') || answerCount > 1) return 'MULTIPLE';
    if (e.includes('judge') || e.includes('true') || e.includes('判断') || optionCount === 2) return 'TRUE_FALSE';
    return 'SINGLE';
  }

  function parseDelimitedImages(raw) {
    const cleaned = String(raw || '').trim();
    if (!cleaned) return [];
    const sep = cleaned.includes('|') ? '|' : cleaned.includes(';') ? ';' : null;
    if (!sep) return [cleaned];
    return Array.from(new Set(cleaned.split(sep).map(s => s.trim()).filter(Boolean)));
  }

  function parseImageList(obj, keys) {
    const result = [];
    for (const key of keys) {
      if (!(key in obj) || obj[key] == null) continue;
      const val = obj[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          const s = String(item || '').trim();
          if (s) result.push(s);
        }
      } else if (typeof val === 'string') {
        result.push(...parseDelimitedImages(val));
      }
      if (result.length > 0) break;
    }
    return Array.from(new Set(result));
  }

  function parseJsonQuestion(obj, bankId, fallbackChapter) {
    if (!obj || typeof obj !== 'object') return null;
    const stem = firstNonBlank(obj.question, obj.stem, obj.title, obj['题目'], obj['题干']);
    if (!stem) return null;

    const chapter = firstNonBlank(
      obj.chapter, obj.section, obj.unit, obj.category, obj['章节'], obj['分类']
    ) || fallbackChapter;

    const options = [];
    const optArr = Array.isArray(obj.options) ? obj.options : Array.isArray(obj['选项']) ? obj['选项'] : null;
    if (optArr) {
      for (const item of optArr) {
        const s = String(item ?? '').trim();
        if (s) options.push(stripOptionPrefix(s));
      }
    } else {
      const optKeys = [
        ['A', 'a', 'optionA', '选项A'],
        ['B', 'b', 'optionB', '选项B'],
        ['C', 'c', 'optionC', '选项C'],
        ['D', 'd', 'optionD', '选项D'],
        ['E', 'e', 'optionE', '选项E'],
        ['F', 'f', 'optionF', '选项F']
      ];
      for (const group of optKeys) {
        const v = firstNonBlank(...group.map(k => obj[k] != null ? String(obj[k]) : ''));
        if (v) options.push(stripOptionPrefix(v));
      }
    }

    if (options.length < 2) return null;

    const rawAnswer = 'answer' in obj ? obj.answer
      : 'answers' in obj ? obj.answers
      : '答案' in obj ? obj['答案']
      : '正确答案' in obj ? obj['正确答案']
      : null;

    const answers = parseAnswers(rawAnswer, options.length);
    if (answers.length === 0) return null;

    const explanation = firstNonBlank(obj.explanation, obj.analysis, obj['解析'], obj['答案解析']);
    const explicitType = firstNonBlank(obj.type, obj['题型']);
    const type = inferQuestionType(explicitType, options.length, answers.length);

    const images = parseImageList(obj, ['images', 'image', 'img', 'picture', '图片', '题干图片']);
    const explanationImages = parseImageList(obj, ['explanationImages', 'explanationImage', 'analysisImages', 'analysisImage', '解析图片']);

    return {
      id: uuid(),
      bankId,
      chapter,
      type,
      stem,
      options,
      answers,
      explanation,
      images,
      explanationImages
    };
  }

  function parseJson(rawText, fallbackName) {
    const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      const bankId = uuid();
      let bankName = (fallbackName || '').trim() || '导入题库';
      let description = '';
      let questionArray = null;

      if (Array.isArray(parsed)) {
        questionArray = parsed;
      } else if (parsed && typeof parsed === 'object') {
        bankName = firstNonBlank(parsed.name, parsed.title, parsed['题库名'], bankName);
        description = firstNonBlank(parsed.description, parsed.desc, parsed['简介']);
        questionArray = parsed.questions || parsed.items || parsed.data || parsed['题目'];
        if (!Array.isArray(questionArray)) {
          return { ok: false, message: 'JSON 中未找到 questions 数组字段。' };
        }
      } else {
        return { ok: false, message: 'JSON 格式不正确。' };
      }

      const questions = [];
      let skipped = 0;
      let lastChapter = '默认章节';

      for (const obj of questionArray) {
        const q = parseJsonQuestion(obj, bankId, lastChapter);
        if (q) {
          lastChapter = q.chapter;
          questions.push(q);
        } else {
          skipped++;
        }
      }

      if (questions.length === 0) {
        return { ok: false, message: '未解析到有效题目，请核对 JSON 格式模板。' };
      }

      const chapters = new Set(questions.map(q => q.chapter)).size;
      return {
        ok: true,
        skippedRows: skipped,
        bank: {
          id: bankId,
          name: bankName,
          description: description || `共 ${questions.length} 题 · ${chapters} 个章节`,
          createdAt: Date.now(),
          questions
        }
      };
    } catch (e) {
      return { ok: false, message: `JSON 解析失败：${e.message || '格式错误'}` };
    }
  }

  function parseCsvRows(input) {
    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < input.length && input[i + 1] === '"') {
            currentField += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          currentRow.push(currentField);
          currentField = '';
        } else if (ch === '\r') {
          if (i + 1 < input.length && input[i + 1] === '\n') i++;
          currentRow.push(currentField);
          currentField = '';
          rows.push(currentRow);
          currentRow = [];
        } else if (ch === '\n') {
          currentRow.push(currentField);
          currentField = '';
          rows.push(currentRow);
          currentRow = [];
        } else {
          currentField += ch;
        }
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      rows.push(currentRow);
    }
    return rows;
  }

  function findCol(header, aliases) {
    for (const alias of aliases) {
      const exact = header.findIndex(h => h === alias);
      if (exact >= 0) return exact;
    }
    for (const alias of aliases) {
      const partial = header.findIndex(h => h.includes(alias));
      if (partial >= 0) return partial;
    }
    return -1;
  }

  function parseCsv(rawText, fallbackName) {
    const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
    const rows = parseCsvRows(cleaned).filter(row => row.some(c => c.trim().length > 0));
    if (rows.length < 2) {
      return { ok: false, message: 'CSV 至少需要包含表头和一行题目数据。' };
    }

    const header = rows[0].map(c => c.trim().toLowerCase());
    const chapterCol = findCol(header, ['chapter', '章节', 'section', 'unit', '分类']);
    const stemCol = findCol(header, ['question', 'stem', 'title', '题目', '题干']);
    const optionsCol = header.findIndex(h => h === 'options' || h === '选项');
    const optACol = findCol(header, ['a', 'optiona', 'option_a', '选项a']);
    const optBCol = findCol(header, ['b', 'optionb', 'option_b', '选项b']);
    const optCCol = findCol(header, ['c', 'optionc', 'option_c', '选项c']);
    const optDCol = findCol(header, ['d', 'optiond', 'option_d', '选项d']);
    const optECol = findCol(header, ['e', 'optione', 'option_e', '选项e']);
    const optFCol = findCol(header, ['f', 'optionf', 'option_f', '选项f']);
    const answerCol = findCol(header, ['answer', 'answers', '答案', '正确答案']);
    const expCol = findCol(header, ['explanation', 'analysis', '解析', '答案解析']);
    const typeCol = findCol(header, ['type', '题型']);
    const expImgCol = findCol(header, ['explanationimage', 'explanation_image', 'explanationimages', '解析图片']);
    const imgCol = header.findIndex((col, idx) =>
      idx !== expImgCol && ['image', 'images', 'img', '图片', '题干图片'].includes(col)
    );

    if (stemCol < 0 || answerCol < 0) {
      return { ok: false, message: 'CSV 表头缺少「题目/question」或「答案/answer」列，请参考导入模板。' };
    }

    const bankId = uuid();
    const questions = [];
    let skipped = 0;
    let lastChapter = '默认章节';

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const cell = (idx) => (idx >= 0 && idx < row.length ? row[idx].trim() : '');
      const stem = cell(stemCol);
      if (!stem) { skipped++; continue; }

      const chapter = cell(chapterCol) || lastChapter;
      const options = [];
      if (optionsCol >= 0 && cell(optionsCol)) {
        const rawOpts = cell(optionsCol);
        const sep = rawOpts.includes('|') ? '|' : ';';
        for (const o of rawOpts.split(sep)) {
          const t = o.trim();
          if (t) options.push(stripOptionPrefix(t));
        }
      } else {
        for (const col of [optACol, optBCol, optCCol, optDCol, optECol, optFCol]) {
          const v = cell(col);
          if (v) options.push(stripOptionPrefix(v));
        }
      }

      if (options.length < 2) { skipped++; continue; }
      const answers = parseAnswers(cell(answerCol), options.length);
      if (answers.length === 0) { skipped++; continue; }

      lastChapter = chapter;
      questions.push({
        id: uuid(),
        bankId,
        chapter,
        type: inferQuestionType(cell(typeCol), options.length, answers.length),
        stem,
        options,
        answers,
        explanation: cell(expCol),
        images: parseDelimitedImages(cell(imgCol)),
        explanationImages: parseDelimitedImages(cell(expImgCol))
      });
    }

    if (questions.length === 0) {
      return { ok: false, message: '未能从 CSV 中解析出有效题目，请核对格式。' };
    }

    const chapters = new Set(questions.map(q => q.chapter)).size;
    return {
      ok: true,
      skippedRows: skipped,
      bank: {
        id: bankId,
        name: (fallbackName || '').trim() || 'CSV 导入题库',
        description: `共 ${questions.length} 题 · ${chapters} 个章节`,
        createdAt: Date.now(),
        questions
      }
    };
  }

  function parseAuto(rawText, fallbackName) {
    const cleaned = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) return { ok: false, message: '文件内容为空，请检查后重试。' };
    return (cleaned.startsWith('{') || cleaned.startsWith('['))
      ? parseJson(cleaned, fallbackName)
      : parseCsv(cleaned, fallbackName);
  }

  return {
    JSON_TEMPLATE,
    CSV_TEMPLATE,
    ZIP_TEMPLATE_GUIDE,
    parseAuto,
    parseJson,
    parseCsv
  };
})();
