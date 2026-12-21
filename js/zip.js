// Zero-dependency ZIP reader for offline PWA (supports STORED method 0 & DEFLATE method 8 via DecompressionStream)
window.QuizZip = (() => {
  const MIME_BY_EXT = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp'
  };

  function hasZipMagic(bytes) {
    return bytes.length >= 4 &&
      bytes[0] === 0x50 && bytes[1] === 0x4B &&
      (bytes[2] === 0x03 || bytes[2] === 0x05);
  }

  function findEOCD(view) {
    const len = view.byteLength;
    const minOffset = Math.max(0, len - 65557);
    for (let i = len - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        return i;
      }
    }
    return -1;
  }

  async function inflateRaw(data) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('当前浏览器不支持内置 ZIP 解压，请升级至 iOS 16.4+ 或使用现代浏览器');
    }
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([data]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  function decodeName(bytes, isUtf8) {
    try {
      return new TextDecoder(isUtf8 ? 'utf-8' : 'utf-8', { fatal: false }).decode(bytes);
    } catch (_) {
      return new TextDecoder().decode(bytes);
    }
  }

  async function extractEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    const eocdOffset = findEOCD(view);
    if (eocdOffset < 0) {
      throw new Error('无效的 ZIP 文件（未找到中央目录）');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const entries = [];
    let offset = cdOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (offset + 46 > bytes.length) break;
      if (view.getUint32(offset, true) !== 0x02014b50) break;

      const flags = view.getUint16(offset + 8, true);
      const method = view.getUint16(offset + 10, true);
      const compSize = view.getUint32(offset + 20, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localHeaderOffset = view.getUint32(offset + 42, true);

      const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLen);
      const isUtf8 = (flags & 0x0800) !== 0;
      const rawName = decodeName(nameBytes, isUtf8).replace(/\\/g, '/').replace(/^\/+/, '');
      offset += 46 + nameLen + extraLen + commentLen;

      if (!rawName || rawName.endsWith('/')) continue;
      if (rawName.startsWith('__MACOSX/')) continue;
      const baseName = rawName.split('/').pop() || '';
      if (baseName.startsWith('._')) continue;

      if (localHeaderOffset + 30 > bytes.length) continue;
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);

      let contentBytes;
      if (method === 0) {
        contentBytes = compData;
      } else if (method === 8) {
        contentBytes = await inflateRaw(compData);
      } else {
        continue; // unsupported compression method
      }

      entries.push({ name: rawName, baseName, data: contentBytes });
    }
    return entries;
  }

  async function importZipFile(file) {
    const ab = await file.arrayBuffer();
    const entries = await extractEntries(ab);
    let dataFileText = null;
    let dataFileName = null;
    const imageEntries = [];

    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      const dot = lower.lastIndexOf('.');
      const ext = dot >= 0 ? lower.slice(dot + 1) : '';
      if ((ext === 'json' || ext === 'csv') && dataFileText === null) {
        dataFileText = new TextDecoder('utf-8').decode(entry.data);
        dataFileName = entry.baseName.replace(/\.[^.]+$/, '');
      } else if (MIME_BY_EXT[ext]) {
        imageEntries.push({
          name: entry.name,
          baseName: entry.baseName,
          blob: new Blob([entry.data], { type: MIME_BY_EXT[ext] })
        });
      }
    }

    if (!dataFileText) {
      return { ok: false, message: 'ZIP 压缩包中未找到 .json 或 .csv 题库文件' };
    }

    const fallbackName = file.name.replace(/\.[^.]+$/, '') || dataFileName || '图文题库';
    const parsed = window.ImportParser.parseAuto(dataFileText, fallbackName);
    if (!parsed.ok) return parsed;

    const bank = parsed.bank;
    const pathMap = new Map();
    const nameMap = new Map();
    const blobsToSave = [];

    imageEntries.forEach((img, idx) => {
      const storageKey = `${bank.id}/${idx}_${img.baseName.toLowerCase()}`;
      const idbRef = `idb://${storageKey}`;
      blobsToSave.push([storageKey, img.blob]);

      const lowerPath = img.name.toLowerCase();
      pathMap.set(lowerPath, idbRef);
      const slashIdx = img.name.indexOf('/');
      if (slashIdx >= 0) {
        const withoutTop = img.name.slice(slashIdx + 1).toLowerCase();
        if (!pathMap.has(withoutTop)) pathMap.set(withoutTop, idbRef);
      }
      const lowerBase = img.baseName.toLowerCase();
      if (!nameMap.has(lowerBase)) nameMap.set(lowerBase, idbRef);
    });

    await window.QuizStorage.saveImageBatch(blobsToSave);

    const resolveRef = (ref) => {
      const norm = String(ref || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
      if (pathMap.has(norm)) return pathMap.get(norm);
      const base = norm.split('/').pop();
      if (nameMap.has(base)) return nameMap.get(base);
      return ref;
    };

    bank.questions = bank.questions.map((q) => ({
      ...q,
      images: (q.images || []).map(resolveRef),
      explanationImages: (q.explanationImages || []).map(resolveRef)
    }));

    return {
      ok: true,
      bank,
      skippedRows: parsed.skippedRows,
      imageCount: imageEntries.length
    };
  }

  return { hasZipMagic, importZipFile };
})();
