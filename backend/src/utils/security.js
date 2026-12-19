'use strict';

const crypto = require('crypto');
const path = require('path');

/**
 * Remove null bytes, comentários HTML (inclusive scripts escondidos),
 * tags HTML/SVG/iframe/script, handlers on*= e protocolos perigosos.
 */
function sanitizeText(value, maxLength = 5000) {
  if (typeof value !== 'string') return '';
  let clean = value
    // Remove caracteres de controlo exceto \t, \n, \r
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    // Remove comentários HTML/condicionais (ex: <!--[if IE]><script>...)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!--[\s\S]*$/g, '')
    // Remove blocos inteiros perigosos
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|applet|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    // Remove quaisquer tags HTML restantes
    .replace(/<[^>]*>/g, '')
    // Neutraliza esquemas de script inline
    .replace(/\b(javascript|vbscript|data)\s*:/gi, '')
    // Remove event handlers soltos ex: onerror=..., onload=...
    .replace(/\bon[a-z]+\s*=/gi, '')
    .trim();

  if (clean.length > maxLength) {
    clean = clean.slice(0, maxLength);
  }
  return clean;
}

/**
 * Verifica se um texto contém tentativas explícitas de XSS/scripts escondidos.
 */
function hasMaliciousMarkup(value) {
  if (typeof value !== 'string') return false;
  const patterns = [
    /<\s*script\b/i,
    /<!--[\s\S]*?(script|onerror|onload|javascript:|vbscript:|<\s*[a-z])/i,
    /\bon(error|load|click|mouseover|focus|blur|animationstart|animationend|toggle|pointerover|input|change)\s*=/i,
    /\b(javascript|vbscript)\s*:/i,
    /\bdata\s*:\s*text\/html/i,
    /<\s*(iframe|object|embed|svg|math|applet|form|link|meta|base)\b/i,
    /\bdocument\s*\.\s*(cookie|write|domain|location)\b/i,
    /\bwindow\s*\.\s*location\b/i,
    /\b(eval|setTimeout|setInterval|Function)\s*\(/i,
    /expression\s*\(/i,
  ];
  return patterns.some((re) => re.test(value));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function generateSecureToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validação de assinatura HMAC-SHA256 para webhook de pagamento.
 * Header esperado: X-SysCare-Signature: sha256=<hex>
 * Header de timestamp: X-SysCare-Timestamp: <unix_seconds>
 * Mensagem assinada: `${timestamp}.${rawBody}`
 */
function verifyWebhookSignature({ rawBody, signatureHeader, timestampHeader, secret, toleranceSeconds = 300 }) {
  if (!secret || secret.length < 32) {
    return { valid: false, reason: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  }
  if (!rawBody || !signatureHeader || !timestampHeader) {
    return { valid: false, reason: 'MISSING_SIGNATURE_HEADERS' };
  }

  const ts = Number.parseInt(String(timestampHeader), 10);
  if (!Number.isFinite(ts)) {
    return { valid: false, reason: 'INVALID_TIMESTAMP' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > toleranceSeconds) {
    return { valid: false, reason: 'TIMESTAMP_OUT_OF_TOLERANCE' };
  }

  const sigParts = String(signatureHeader).trim().split('=');
  if (sigParts.length !== 2 || sigParts[0] !== 'sha256' || !/^[0-9a-f]{64}$/i.test(sigParts[1])) {
    return { valid: false, reason: 'MALFORMED_SIGNATURE' };
  }

  const payloadToSign = Buffer.concat([
    Buffer.from(`${ts}.`, 'utf8'),
    Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8'),
  ]);

  const expectedHex = crypto.createHmac('sha256', secret).update(payloadToSign).digest('hex');
  const valid = timingSafeEqualStr(expectedHex.toLowerCase(), sigParts[1].toLowerCase());
  return { valid, reason: valid ? 'OK' : 'SIGNATURE_MISMATCH' };
}

/**
 * Verifica os "magic bytes" reais do ficheiro para impedir bypass por extensão/MIME falso.
 */
function detectFileSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }

  // Bloqueia executáveis conhecidos (Windows PE/MZ, Linux ELF)
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46)
  ) {
    return 'BLOCKED_EXECUTABLE_BINARY';
  }

  // TXT: apenas bytes imprimíveis UTF-8 / ASCII (sem null bytes nem assinatura executável)
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  const hasBinary = sample.some((byte) => byte === 0 || (byte < 0x09) || (byte > 0x0d && byte < 0x20));
  if (!hasBinary) {
    const textPreview = sample.toString('utf8');
    // Recusa scripts, PHP, HTML, SVG, shell scripts camuflados como .txt
    if (
      /^\s*(#!|<\?php|<\?xml)/i.test(textPreview) ||
      /<\s*(script|svg|html|iframe|body|object|embed)\b|<!doctype\s+html|\bon(error|load)\s*=|\bjavascript\s*:/i.test(textPreview)
    ) {
      return 'BLOCKED_EXECUTABLE_TEXT';
    }
    return 'text/plain';
  }

  return null;
}

function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || 'ficheiro')).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'ficheiro';
}

function getClientIp(req) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return String(ip).replace(/^::ffff:/, '').slice(0, 45);
}

function maskIdentifier(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/[^a-zA-Z0-9]/g, '');
  if (cleaned.length <= 3) return '***';
  return `***-***-${cleaned.slice(-3)}`;
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return null;
  const [user, domain] = email.split('@');
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}***@${domain}`;
}

function roundMoney(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

module.exports = {
  sanitizeText,
  hasMaliciousMarkup,
  escapeHtml,
  sha256Hex,
  generateSecureToken,
  timingSafeEqualStr,
  verifyWebhookSignature,
  detectFileSignature,
  sanitizeFilename,
  getClientIp,
  maskIdentifier,
  maskEmail,
  roundMoney,
};
