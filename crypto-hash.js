/**
 * Mô-đun băm SHA-256 & mã hóa/giải mã tệp .KSEAL bằng Web Crypto API (PBKDF2 + AES-256-GCM)
 */
const KerSealCrypto = (() => {
  const KSEAL_MAGIC = new Uint8Array([0x4b, 0x53, 0x45, 0x41, 0x4c, 0x47, 0x43, 0x4d]); // "KSEALGCM"

  async function sha256Hex(arrayBuffer) {
    const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function deriveAesGcmKey(password, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: 150000,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptBytesWithPassword(plainBuffer, origFilename, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesGcmKey(password, salt);

    const metaBytes = new TextEncoder().encode(JSON.stringify({ name: origFilename }));
    const cipherBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: metaBytes },
      key,
      plainBuffer
    );
    const cipherBytes = new Uint8Array(cipherBuffer);

    const lenBuf = new Uint8Array(4);
    new DataView(lenBuf.buffer).setUint32(0, metaBytes.length, false);

    const totalLen = KSEAL_MAGIC.length + salt.length + iv.length + 4 + metaBytes.length + cipherBytes.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    out.set(KSEAL_MAGIC, pos); pos += KSEAL_MAGIC.length;
    out.set(salt, pos); pos += salt.length;
    out.set(iv, pos); pos += iv.length;
    out.set(lenBuf, pos); pos += 4;
    out.set(metaBytes, pos); pos += metaBytes.length;
    out.set(cipherBytes, pos);

    return out.buffer;
  }

  async function decryptKsealBuffer(ksealBuffer, password) {
    const bytes = new Uint8Array(ksealBuffer);
    const minLen = KSEAL_MAGIC.length + 16 + 12 + 4 + 16;
    if (bytes.length < minLen) {
      throw new Error('Tệp .kseal không hợp lệ hoặc bị cắt cụt.');
    }
    for (let i = 0; i < KSEAL_MAGIC.length; i++) {
      if (bytes[i] !== KSEAL_MAGIC[i]) {
        throw new Error('Định dạng tệp .kseal không khớp.');
      }
    }

    let pos = KSEAL_MAGIC.length;
    const salt = bytes.slice(pos, pos + 16); pos += 16;
    const iv = bytes.slice(pos, pos + 12); pos += 12;
    const metaLen = new DataView(bytes.buffer, bytes.byteOffset + pos, 4).getUint32(0, false); pos += 4;
    if (pos + metaLen >= bytes.length) {
      throw new Error('Phần metadata của tệp .kseal bị hỏng.');
    }
    const metaBytes = bytes.slice(pos, pos + metaLen); pos += metaLen;
    const cipherBytes = bytes.slice(pos);

    const key = await deriveAesGcmKey(password, salt);
    let plainBuffer;
    try {
      plainBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: metaBytes },
        key,
        cipherBytes
      );
    } catch (_) {
      throw new Error('Mật khẩu không đúng hoặc tệp đã bị can thiệp làm sai lệch dữ liệu.');
    }

    const meta = JSON.parse(new TextDecoder().decode(metaBytes));
    return {
      origName: KerSealValidator.cleanBaseName(meta.name || 'restored_file.bin'),
      plainBuffer
    };
  }

  return {
    sha256Hex,
    encryptBytesWithPassword,
    decryptKsealBuffer
  };
})();