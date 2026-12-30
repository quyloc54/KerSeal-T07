/**
 * Mô-đun kiểm tra chính sách an toàn tệp tin & gói lưu trữ (T07 - KerSeal)
 */
const KerSealValidator = (() => {
  const POLICY = {
    EXEC_EXTS: ['.exe', '.scr', '.bat', '.cmd', '.ps1', '.vbs', '.js', '.jse', '.wsf', '.wsh', '.msi', '.com', '.pif', '.hta', '.dll'],
    DOC_EXTS: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.jpg', '.jpeg', '.png'],
    MAX_RATIO: 40.0,
    MAX_FILES: 3000,
    MAX_BYTES: 1024 * 1024 * 1024 // 1 GB
  };

  function cleanBaseName(entryPath) {
    const parts = String(entryPath || '')
      .replace(/\\/g, '/')
      .split('/')
      .filter((p) => p && p !== '.' && p !== '..');
    return parts.pop() || 'recovered_file.bin';
  }

  function sanitizeArchivePath(entryPath) {
    return String(entryPath || '')
      .replace(/\\/g, '/')
      .split('/')
      .filter((s) => s && s !== '.' && s !== '..')
      .join('/');
  }

  function checkEntryRisks(entryName, compBytes, uncompBytes) {
    const issues = [];
    const norm = String(entryName || '').replace(/\\/g, '/');
    const parts = norm.split('/');

    if (norm.startsWith('/') || parts.includes('..') || /^[a-zA-Z]:/.test(norm)) {
      issues.push(`Path Traversal / Zip Slip: Đường dẫn "${entryName}" có nguy cơ ghi thoát thư mục đích.`);
    }

    const fileName = (parts[parts.length - 1] || '').toLowerCase();
    if (fileName) {
      const dotParts = fileName.split('.');
      if (dotParts.length >= 3) {
        const lastExt = '.' + dotParts[dotParts.length - 1];
        const prevExt = '.' + dotParts[dotParts.length - 2];
        if (POLICY.EXEC_EXTS.includes(lastExt) && POLICY.DOC_EXTS.includes(prevExt)) {
          issues.push(`Đuôi tệp giả mạo: "${fileName}" ngụy trang ${prevExt} nhưng có phần mở rộng thực thi ${lastExt}.`);
        } else if (POLICY.EXEC_EXTS.includes(lastExt)) {
          issues.push(`Tệp thực thi: "${fileName}" mang đuôi ${lastExt}.`);
        }
      } else if (dotParts.length === 2) {
        const ext = '.' + dotParts[1];
        if (POLICY.EXEC_EXTS.includes(ext)) {
          issues.push(`Tệp thực thi / kịch bản: "${fileName}" (${ext}).`);
        }
      }
    }

    if (compBytes > 0 && uncompBytes / compBytes > POLICY.MAX_RATIO) {
      issues.push(`Bất thường tỷ lệ nén: ${(uncompBytes / compBytes).toFixed(1)}x ở mục "${entryName}".`);
    }

    return issues;
  }

  function checkArchiveLimits(entryCount, totalUncompBytes, formatSizeFn) {
    const warnings = [];
    if (entryCount > POLICY.MAX_FILES) {
      warnings.push(`Số lượng mục (${entryCount}) vượt ngưỡng khuyến nghị (${POLICY.MAX_FILES}).`);
    }
    if (totalUncompBytes > POLICY.MAX_BYTES) {
      warnings.push(`Tổng dung lượng giải nén (${formatSizeFn(totalUncompBytes)}) vượt ngưỡng 1 GB.`);
    }
    return warnings;
  }

  return {
    POLICY,
    cleanBaseName,
    sanitizeArchivePath,
    checkEntryRisks,
    checkArchiveLimits
  };
})();