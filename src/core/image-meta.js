'use strict';
/**
 * 图片尺寸解析、缓存与 Token 估算模块 (image-meta.js)
 */

function getImageDimensions(buf) {
  try {
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length >= 10 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4D) {
      return { width: Math.abs(buf.readInt32LE(18)), height: Math.abs(buf.readInt32LE(22)) };
    }
    if (buf.length >= 16 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8 ' && buf.length >= 30) {
        if ((buf[20] & 0x01) === 0 && buf[23] === 0x9D && buf[24] === 0x01 && buf[25] === 0x2A) {
          const width = buf.readUInt16LE(26) & 0x3FFF;
          const height = buf.readUInt16LE(28) & 0x3FFF;
          if (width > 0 && height > 0) return { width, height };
        }
      } else if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2F) {
        const packed = buf.readUInt32LE(21);
        const width = (packed & 0x3FFF) + 1;
        const height = ((packed >>> 14) & 0x3FFF) + 1;
        if (width > 0 && height > 0) return { width, height };
      } else if (chunk === 'VP8X' && buf.length >= 30) {
        const width = buf.readUIntLE(24, 3) + 1;
        const height = buf.readUIntLE(27, 3) + 1;
        if (width > 0 && height > 0) return { width, height };
      }
    }
    if (buf.length >= 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
      let offset = 2;
      while (offset < buf.length - 8) {
        if (buf[offset] === 0xFF && [0xC0, 0xC1, 0xC2, 0xC3].includes(buf[offset + 1])) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        } else if (buf[offset] === 0xFF) {
          const len = buf.readUInt16BE(offset + 2);
          offset += 2 + len;
        } else {
          offset++;
        }
      }
    }
  } catch { }
  return { width: null, height: null };
}

const INLINE_IMAGE_DIMS_CACHE = new Map();
const MAX_INLINE_IMAGE_DIMS_CACHE = 512;

/**
 * 解析并缓存内联 Base64 图片尺寸与字节长度，优先仅解码头部前 128 个字符以降低大图片内存分配（来自 PR #36）
 */
function inspectInlineImageMeta(uri, mime, b64) {
  const safeUri = String(uri || '');
  const safeMime = String(mime || '').toLowerCase();
  const raw = String(b64 || '');
  const cacheKey = raw.length <= 256
    ? `${safeMime}|${raw}`
    : `${safeUri}|${safeMime}|${raw.length}|${raw.slice(0, 64)}|${raw.slice(-64)}`;

  if (INLINE_IMAGE_DIMS_CACHE.has(cacheKey)) {
    return { ...INLINE_IMAGE_DIMS_CACHE.get(cacheKey), cacheHit: true };
  }

  let dims = { width: null, height: null };
  let bytes = 0;
  const hasWhitespace = raw.indexOf('\n') !== -1 || raw.indexOf('\r') !== -1 || raw.indexOf(' ') !== -1 || raw.indexOf('\t') !== -1;

  if (!hasWhitespace && raw.length > 128) {
    // PNG/GIF/BMP/WebP 宽高均在前 30 字节内，先解码前 128 字符避免每次全量分配 Buffer
    const headDims = getImageDimensions(Buffer.from(raw.slice(0, 128), 'base64'));
    if (headDims.width && headDims.height) {
      dims = headDims;
      bytes = Buffer.byteLength(raw, 'base64');
    } else {
      const fullBuf = Buffer.from(raw, 'base64');
      dims = getImageDimensions(fullBuf);
      bytes = fullBuf.length;
    }
  } else {
    const fullBuf = Buffer.from(raw, 'base64');
    dims = getImageDimensions(fullBuf);
    bytes = fullBuf.length;
  }

  const meta = { width: dims.width, height: dims.height, bytes };
  if (INLINE_IMAGE_DIMS_CACHE.size >= MAX_INLINE_IMAGE_DIMS_CACHE && !INLINE_IMAGE_DIMS_CACHE.has(cacheKey)) {
    const oldest = INLINE_IMAGE_DIMS_CACHE.keys().next().value;
    if (oldest !== undefined) INLINE_IMAGE_DIMS_CACHE.delete(oldest);
  }
  INLINE_IMAGE_DIMS_CACHE.set(cacheKey, meta);
  return { ...meta, cacheHit: false };
}

function calcImageTokens(w, h) {
  if (!w || !h) return [258, 1120];
  if (w <= 384 && h <= 384) return [258, 258];
  const tiles = Math.ceil(w / 768) * Math.ceil(h / 768);
  const tok = tiles * 258;
  return [tok, Math.max(tok, (w > 384 || h > 384) ? 1120 : 258)];
}

module.exports = {
  INLINE_IMAGE_DIMS_CACHE,
  getImageDimensions,
  inspectInlineImageMeta,
  calcImageTokens
};
