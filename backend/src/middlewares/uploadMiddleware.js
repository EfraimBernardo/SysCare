'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { config } = require('../config/env');
const { UPLOAD_ALLOWLIST } = require('../config/constants');
const { AppError } = require('../utils/errors');
const { detectFileSignature, sanitizeFilename, sha256Hex } = require('../utils/security');
const { createSecurityAlert } = require('../services/auditService');

const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

function createUploadMiddleware(categoria = 'RECEPCAO') {
  const rules = UPLOAD_ALLOWLIST[categoria];
  if (!rules) {
    throw new Error(`Categoria de upload inválida: ${categoria}`);
  }

  const maxBytes = config.security.maxUploadMb * 1024 * 1024;

  const uploader = multer({
    storage: multer.memoryStorage(), // Valida magic bytes em memória ANTES de tocar no disco
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 5,
    },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      const mime = String(file.mimetype || '').toLowerCase();

      if (!rules.exts.includes(ext) || !rules.mimes.includes(mime)) {
        return cb(
          new AppError(
            400,
            `Tipo de ficheiro não permitido. Formatos aceites: ${rules.exts.join(', ')}`,
            'INVALID_FILE_TYPE'
          )
        );
      }
      return cb(null, true);
    },
  }).single('ficheiro');

  return (req, res, next) => {
    uploader(req, res, async (err) => {
      if (err) {
        if (err.code === 'INVALID_FILE_TYPE') {
          await createSecurityAlert({
            req,
            tipo: 'UPLOAD_SUSPEITO',
            utilizadorId: req.user ? req.user.id : null,
            descricao: `Upload bloqueado por extensão/MIME inválido na categoria ${categoria}.`,
          });
        }
        return next(err);
      }

      if (!req.file) {
        return next(new AppError(400, 'Nenhum ficheiro enviado no campo "ficheiro".', 'FILE_REQUIRED'));
      }

      // Inspeção real de magic bytes (impede ficheiros executáveis/PHP/SVG/HTML disfarçados)
      const detectedMime = detectFileSignature(req.file.buffer);
      if (!detectedMime || detectedMime === 'BLOCKED_EXECUTABLE_TEXT' || !rules.mimes.includes(detectedMime)) {
        await createSecurityAlert({
          req,
          tipo: 'UPLOAD_SUSPEITO',
          utilizadorId: req.user ? req.user.id : null,
          descricao: `Magic bytes suspeitos/incompatíveis detetados (${detectedMime || 'desconhecido'}) para "${sanitizeFilename(req.file.originalname)}".`,
        });
        return next(
          new AppError(
            400,
            'Conteúdo do ficheiro inválido ou incompatível com a extensão declarada.',
            'FILE_SIGNATURE_MISMATCH'
          )
        );
      }

      // Determina pasta segura dentro de backend/uploads/
      const subDir = categoria === 'REMOTO' ? 'remoto' : 'recepcao';
      const targetDir = path.resolve(UPLOADS_ROOT, subDir);
      fs.mkdirSync(targetDir, { recursive: true });

      const extMap = {
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'application/pdf': '.pdf',
        'text/plain': '.txt',
      };
      const safeExt = extMap[detectedMime];
      const storedName = `${crypto.randomUUID()}${safeExt}`;
      const absolutePath = path.resolve(targetDir, storedName);

      // Defesa contra path traversal
      if (!absolutePath.startsWith(targetDir + path.sep)) {
        return next(new AppError(400, 'Caminho de ficheiro inválido.', 'PATH_TRAVERSAL_BLOCKED'));
      }

      await fs.promises.writeFile(absolutePath, req.file.buffer, { flag: 'wx', mode: 0o640 });

      req.validatedFile = {
        categoria,
        nome_original_seguro: sanitizeFilename(req.file.originalname),
        caminho_relativo: `${subDir}/${storedName}`,
        mime_type: detectedMime,
        tamanho_bytes: req.file.buffer.length,
        sha256_hash: sha256Hex(req.file.buffer),
      };

      return next();
    });
  };
}

function resolveSafeUploadPath(relativePath) {
  const normalized = String(relativePath || '').replace(/\\/g, '/');
  if (!/^(recepcao|remoto)\/[0-9a-f-]{36}\.(jpg|png|webp|pdf|txt)$/i.test(normalized)) {
    return null;
  }
  const full = path.resolve(UPLOADS_ROOT, normalized);
  if (!full.startsWith(UPLOADS_ROOT + path.sep)) {
    return null;
  }
  return full;
}

module.exports = {
  createUploadMiddleware,
  resolveSafeUploadPath,
  UPLOADS_ROOT,
};
