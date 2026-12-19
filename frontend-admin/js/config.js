// Configuração pública do cliente ADMIN (NUNCA colocar chaves de API ou segredos aqui!)
export const API_BASE_URL =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:3000/api'
    : `${window.location.origin}/api`;

export const PORTAL_SCOPE = 'admin';
