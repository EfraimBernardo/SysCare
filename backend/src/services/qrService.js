'use strict';

const QRCode = require('qrcode');
const { config } = require('../config/env');
const { generateSecureToken } = require('../utils/security');

function generateOrderQrToken() {
  // 24 bytes = 48 hex chars (192 bits de entropia, não sequencial)
  return generateSecureToken(24);
}

function buildTrackingUrl(token) {
  const base = config.urls.publicTrackingBase.replace(/\/+$/, '');
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}token=${encodeURIComponent(token)}`;
}

async function generateQrDataUrl(token) {
  const trackingUrl = buildTrackingUrl(token);
  const dataUrl = await QRCode.toDataURL(trackingUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 280,
    color: {
      dark: '#0F304E',
      light: '#FFFFFF',
    },
  });
  return { trackingUrl, dataUrl };
}

module.exports = {
  generateOrderQrToken,
  buildTrackingUrl,
  generateQrDataUrl,
};
