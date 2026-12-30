/**
 * Mô-đun xử lý nén/giải nén đa định dạng (ZIP, RAR, 7Z, ISO, TAR, TAR.GZ, GZ), phục hồi tệp lỗi & tạo mẫu test
 */
const KerSealArchive = (() => {
  function isZipSignature(buf) {
    const b = new Uint8Array(buf);
    return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07);
  }

  function isGzipSignature(buf) {
    const b = new Uint8Array(buf);
    return b.length >= 3 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 0x08;
  }

  function isRarSignature(buf) {
    const b = new Uint8Array(buf);
    return (
      b.length >= 7 &&
      b[0] === 0x52 &&
      b[1] === 0x61 &&
      b[2] === 0x72 &&
      b[3] === 0x21 &&
      b[4] === 0x1a &&
      b[5] === 0x07 &&
      (b[6] === 0x00 || b[6] === 0x01)
    );
  }

  function is7zSignature(buf) {
    const b = new Uint8Array(buf);
    return (
      b.length >= 6 &&
      b[0] === 0x37 &&
      b[1] === 0x7a &&
      b[2] === 0xbc &&
      b[3] === 0xaf &&
      b[4] === 0x27 &&
      b[5] === 0x1c
    );
  }

  function parseTarEntries(tarBytes) {
    const entries = [];
    let offset = 0;
    const decoder = new TextDecoder('utf-8', { fatal: false });

    while (offset + 512 <= tarBytes.length) {
      const block = tarBytes.subarray(offset, offset + 512);
      let allZero = true;
      for (let i = 0; i < 512; i++) {
        if (block[i] !== 0) { allZero = false; break; }
      }
      if (allZero) break;

      let rawName = decoder.decode(block.subarray(0, 100)).replace(/\0.*$/, '').trim();
      const prefix = decoder.decode(block.subarray(345, 500)).replace(/\0.*$/, '').trim();
      if (prefix) rawName = `${prefix}/${rawName}`;

      const sizeOctal = decoder.decode(block.subarray(124, 136)).replace(/\0.*$/, '').trim();
      const fileSize = parseInt(sizeOctal, 8) || 0;
      const typeFlag = String.fromCharCode(block[156] || 48);

      offset += 512;
      if (offset + fileSize > tarBytes.length) break;

      const data = tarBytes.slice(offset, offset + fileSize);
      if (rawName && (typeFlag === '0' || typeFlag === '\0')) {
        entries.push({ name: rawName, size: fileSize, data });
      }
      offset += Math.ceil(fileSize / 512) * 512;
    }
    return entries;
  }

  async function gunzipBuffer(gzBuffer) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Trình duyệt hiện tại chưa hỗ trợ DecompressionStream cho GZIP.');
    }
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([gzBuffer]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer();
  }

  async function extractWithLibarchive(arrayBuffer, filename) {
    if (typeof Archive === 'undefined') {
      throw new Error('Chưa nạp thư viện WebAssembly libarchive.js trong index.html.');
    }
    Archive.init({ workerUrl: './js/libarchive/worker-bundle.js' });
    const archive = await Archive.open(new File([arrayBuffer], filename));
    const extractedTree = await archive.extractFiles();
    const flatFiles = [];

    async function walkTree(node, prefix = '') {
      for (const key of Object.keys(node)) {
        const val = node[key];
        if (val instanceof File) {
          const entryPath = prefix + val.name;
          const rawData = new Uint8Array(await val.arrayBuffer());
          flatFiles.push({ name: entryPath, data: rawData });
        } else if (val && typeof val === 'object') {
          await walkTree(val, `${prefix}${key}/`);
        }
      }
    }

    await walkTree(extractedTree);
    return flatFiles;
  }

  async function compressQueueToZip(queueItems, deflateLevel) {
    const zip = new JSZip();
    let rawTotal = 0;

    for (const item of queueItems) {
      const buf = await item.file.arrayBuffer();
      rawTotal += buf.byteLength;
      zip.file(item.relPath, buf);
    }

    const zipBuffer = await zip.generateAsync({
      type: 'arraybuffer',
      compression: deflateLevel === 0 ? 'STORE' : 'DEFLATE',
      compressionOptions: { level: deflateLevel === 0 ? 1 : deflateLevel }
    });

    return { zipBuffer, rawTotal };
  }

  async function inspectArchiveBuffer(arrayBuffer, filename, formatSizeFn) {
    const lower = filename.toLowerCase();
    const sha = await KerSealCrypto.sha256Hex(arrayBuffer);
    const compBytes = arrayBuffer.byteLength;
    const entries = [];
    const globalAlerts = [];
    let formatLabel = filename.split('.').pop().toUpperCase() || 'ARCHIVE';
    let totalUncomp = 0;

    if (lower.endsWith('.kseal')) {
      formatLabel = 'KSEAL (AES-GCM)';
      globalAlerts.push('Gói được khóa mật khẩu (.kseal). Hãy sang tab "5. Khóa / Mở Mật Khẩu Tệp" để nhập mật khẩu giải mã.');
    } else if (isZipSignature(arrayBuffer)) {
      formatLabel = 'ZIP';
      try {
        const zip = await JSZip.loadAsync(arrayBuffer);
        for (const key of Object.keys(zip.files)) {
          const zf = zip.files[key];
          if (zf.dir) continue;
          let rawData = null;
          let errMsg = null;
          try {
            rawData = await zf.async('uint8array');
          } catch (e) {
            errMsg = e.message || 'Lỗi giải nén luồng dữ liệu';
          }
          const uncomp = rawData ? rawData.byteLength : 0;
          const estComp = zf._data && typeof zf._data.compressedSize === 'number'
            ? zf._data.compressedSize
            : Math.max(1, Math.round(uncomp * 0.5));
          totalUncomp += uncomp;

          const eAlerts = KerSealValidator.checkEntryRisks(key, estComp, uncomp);
          if (errMsg) eAlerts.push(`Lỗi dữ liệu nén ở "${key}": ${errMsg}`);
          globalAlerts.push(...eAlerts);

          entries.push({
            name: key,
            comp: estComp,
            uncomp,
            data: rawData,
            corrupt: Boolean(errMsg),
            risky: eAlerts.length > 0,
            alerts: eAlerts
          });
        }
      } catch (err) {
        globalAlerts.push(`Cấu trúc ZIP bị lỗi: ${err.message}. Có thể thử tab "4. Phục Hồi Tệp Lỗi".`);
      }
    } else if (isRarSignature(arrayBuffer) || is7zSignature(arrayBuffer) || lower.endsWith('.rar') || lower.endsWith('.7z')) {
      formatLabel = isRarSignature(arrayBuffer) || lower.endsWith('.rar') ? 'RAR' : '7Z';
      if (typeof Archive !== 'undefined') {
        try {
          const extractedList = await extractWithLibarchive(arrayBuffer, filename);
          for (const item of extractedList) {
            const uncomp = item.data.byteLength;
            const estComp = Math.max(1, Math.round(uncomp * 0.5));
            totalUncomp += uncomp;

            const eAlerts = KerSealValidator.checkEntryRisks(item.name, estComp, uncomp);
            globalAlerts.push(...eAlerts);

            entries.push({
              name: item.name,
              comp: estComp,
              uncomp,
              data: item.data,
              corrupt: false,
              risky: eAlerts.length > 0,
              alerts: eAlerts
            });
          }
        } catch (err) {
          globalAlerts.push(`Không thể giải nén gói ${formatLabel}: ${err.message}`);
        }
      } else {
        const fileAlerts = KerSealValidator.checkEntryRisks(filename, compBytes, compBytes);
        globalAlerts.push(...fileAlerts);
        globalAlerts.push(
          `Định dạng ${formatLabel}: Đã quét rủi ro tên tệp & tính SHA-256. Để giải nén sâu từng tệp bên trong ${formatLabel} trên trình duyệt, hãy nhúng thư viện WebAssembly libarchive.js.`
        );
        entries.push({
          name: filename,
          comp: compBytes,
          uncomp: compBytes,
          data: new Uint8Array(arrayBuffer),
          corrupt: false,
          risky: fileAlerts.length > 0,
          alerts: fileAlerts
        });
      }
    } else if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || (lower.endsWith('.gz') && isGzipSignature(arrayBuffer))) {
      try {
        const inflated = await gunzipBuffer(arrayBuffer);
        const parsedTar = parseTarEntries(new Uint8Array(inflated));
        if (parsedTar.length > 0) {
          formatLabel = 'TAR.GZ';
          for (const item of parsedTar) {
            totalUncomp += item.size;
            const eAlerts = KerSealValidator.checkEntryRisks(item.name, Math.max(1, Math.round(item.size * 0.4)), item.size);
            globalAlerts.push(...eAlerts);
            entries.push({
              name: item.name,
              comp: Math.round(item.size * 0.4),
              uncomp: item.size,
              data: item.data,
              corrupt: false,
              risky: eAlerts.length > 0,
              alerts: eAlerts
            });
          }
        } else {
          formatLabel = 'GZIP';
          const innerName = filename.replace(/\.gz$/i, '') || 'decompressed_file';
          totalUncomp = inflated.byteLength;
          const eAlerts = KerSealValidator.checkEntryRisks(innerName, compBytes, totalUncomp);
          globalAlerts.push(...eAlerts);
          entries.push({
            name: innerName,
            comp: compBytes,
            uncomp: totalUncomp,
            data: new Uint8Array(inflated),
            corrupt: false,
            risky: eAlerts.length > 0,
            alerts: eAlerts
          });
        }
      } catch (err) {
        globalAlerts.push(`Không thể giải nén GZIP/TAR.GZ: ${err.message}`);
      }
    } else if (lower.endsWith('.tar')) {
      formatLabel = 'TAR';
      const parsedTar = parseTarEntries(new Uint8Array(arrayBuffer));
      for (const item of parsedTar) {
        totalUncomp += item.size;
        const eAlerts = KerSealValidator.checkEntryRisks(item.name, item.size, item.size);
        globalAlerts.push(...eAlerts);
        entries.push({
          name: item.name,
          comp: item.size,
          uncomp: item.size,
          data: item.data,
          corrupt: false,
          risky: eAlerts.length > 0,
          alerts: eAlerts
        });
      }
    } else {
      formatLabel = formatLabel || 'OTHER';
      const fileAlerts = KerSealValidator.checkEntryRisks(filename, compBytes, compBytes);
      globalAlerts.push(...fileAlerts);
      globalAlerts.push(
        `Định dạng ${formatLabel}: Đã quét rủi ro tên tệp & tính SHA-256. Với gói .ISO chuyên biệt, có thể tải bản gốc hoặc dùng tab Khóa mật khẩu.`
      );
      entries.push({
        name: filename,
        comp: compBytes,
        uncomp: compBytes,
        data: new Uint8Array(arrayBuffer),
        corrupt: false,
        risky: fileAlerts.length > 0,
        alerts: fileAlerts
      });
    }

    globalAlerts.push(...KerSealValidator.checkArchiveLimits(entries.length, totalUncomp, formatSizeFn));
    const ratio = compBytes > 0 ? totalUncomp / compBytes : 0;

    return {
      filename,
      formatLabel,
      sha,
      compBytes,
      totalUncomp,
      ratio,
      entries,
      alerts: globalAlerts
    };
  }

  async function buildCleanZipBlob(entries) {
    const cleanOnes = entries.filter((e) => !e.risky && !e.corrupt && e.data);
    if (cleanOnes.length === 0) return null;

    const zip = new JSZip();
    for (const c of cleanOnes) {
      const safePath = KerSealValidator.sanitizeArchivePath(c.name) || KerSealValidator.cleanBaseName(c.name);
      zip.file(safePath, c.data);
    }
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    return { blob, count: cleanOnes.length };
  }

  async function recoverCorruptedZipBuffer(arrayBuffer) {
    const recovered = [];
    const failed = [];

    try {
      const zip = await JSZip.loadAsync(arrayBuffer);
      for (const name of Object.keys(zip.files)) {
        const item = zip.files[name];
        if (item.dir) continue;
        const norm = name.replace(/\\/g, '/');
        if (norm.startsWith('/') || norm.split('/').includes('..')) {
          failed.push({ name, reason: 'Đường dẫn thoát thư mục (..)' });
          continue;
        }
        try {
          const bytes = await item.async('uint8array');
          recovered.push({ name: KerSealValidator.cleanBaseName(name), bytes });
        } catch (err) {
          failed.push({ name, reason: err.message || 'Hỏng luồng nén DEFLATE' });
        }
      }
    } catch (_) {
      const bytes = new Uint8Array(arrayBuffer);
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let partCounter = 0;
      for (let i = 0; i < bytes.length - 30; i++) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) {
          partCounter += 1;
          const method = bytes[i + 8] | (bytes[i + 9] << 8);
          const compSize = new DataView(bytes.buffer, bytes.byteOffset + i + 18, 4).getUint32(0, true);
          const nameLen = bytes[i + 26] | (bytes[i + 27] << 8);
          const extraLen = bytes[i + 28] | (bytes[i + 29] << 8);
          const entryName = decoder.decode(bytes.slice(i + 30, i + 30 + nameLen)) || `part_${partCounter}.bin`;
          const dataStart = i + 30 + nameLen + extraLen;

          if (method === 0 && compSize > 0 && dataStart + compSize <= bytes.length) {
            recovered.push({ name: KerSealValidator.cleanBaseName(entryName), bytes: bytes.slice(dataStart, dataStart + compSize) });
          } else {
            failed.push({ name: entryName, reason: 'Header trung tâm lỗi hoặc luồng nén bị hỏng' });
          }
        }
      }
      if (partCounter === 0) {
        return { recovered: [], failed: [], unrecognized: true };
      }
    }

    let bundleBlob = null;
    if (recovered.length > 0) {
      const outZip = new JSZip();
      for (const r of recovered) outZip.file(r.name, r.bytes);
      bundleBlob = await outZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    }

    return { recovered, failed, bundleBlob, unrecognized: false };
  }

  async function createSampleBuffer(type) {
    const zip = new JSZip();

    if (type === 'normal') {
      zip.file('docs/ghi_chu.txt', 'Tai lieu hop le thuoc goi mau 01_normal.zip cua T07 - KerSeal.\n');
      zip.file('data/thong_ke.csv', 'ma_so,don_vi,trang_thai\n01,T07,An toan\n02,CNTT,Toan ven\n');
      return { name: '01_normal.zip', buffer: await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }) };
    }

    if (type === 'fake_ext') {
      zip.file('hoa_don.pdf.exe', 'MZ_FAKE_EXECUTABLE_TEST_SAMPLE');
      zip.file('bao_cao_nhanh.docx.scr', 'SCR_FAKE_SCREEN_SAVER_TEST_SAMPLE');
      zip.file('huong_dan.txt', 'Tep van ban binh thuong.');
      return { name: '02_fake_ext.zip', buffer: await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }) };
    }

    if (type === 'traversal') {
      zip.file('../thoat_thu_muc.txt', 'Thu nghiem duong dan lui thu muc (..) - Zip Slip');
      zip.file('..\\..\\ghi_de_ngoai.txt', 'Thu nghiem duong dan lui kieu Windows');
      zip.file('hop_le/du_lieu.txt', 'Tep hop le trong thu muc con.');
      return { name: '03_path_traversal.zip', buffer: await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }) };
    }

    zip.file('ok_file.txt', 'Du lieu trong tep ok_file.txt van nguyen ven va co the phuc hoi.\n', { compression: 'STORE' });
    zip.file('broken_file.txt', 'Noi dung bi lam hong luong nen deflate de test phuc hoi tung phan. '.repeat(24), { compression: 'DEFLATE' });
    const raw = await zip.generateAsync({ type: 'arraybuffer' });
    const bytes = new Uint8Array(raw);
    const marker = new TextEncoder().encode('broken_file.txt');
    for (let i = 0; i < bytes.length - marker.length; i++) {
      let matched = true;
      for (let j = 0; j < marker.length; j++) {
        if (bytes[i + j] !== marker[j]) { matched = false; break; }
      }
      if (matched) {
        const start = Math.min(bytes.length - 1, i + marker.length + 4);
        const end = Math.min(bytes.length, start + 18);
        for (let k = start; k < end; k++) bytes[k] ^= 0xff;
        break;
      }
    }
    return { name: '04_corrupted.zip', buffer: bytes.buffer };
  }

  return {
    compressQueueToZip,
    inspectArchiveBuffer,
    buildCleanZipBlob,
    recoverCorruptedZipBuffer,
    createSampleBuffer
  };
})();