import { API_BASE_URL, PORTAL_SCOPE } from './config.js';

let memoryCsrfToken = null;

function readCookie(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setCsrfToken(token) {
  if (token) memoryCsrfToken = token;
}

export function getCsrfToken() {
  return readCookie('syscare_csrf') || memoryCsrfToken || '';
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = options.body instanceof FormData;

  const headers = {
    'X-SysCare-Portal': PORTAL_SCOPE,
    ...(options.headers || {}),
  };

  if (!isFormData && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include', // Envia cookies HttpOnly com segurança
    headers,
    body: isFormData
      ? options.body
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (data && data.csrfToken) {
    setCsrfToken(data.csrfToken);
  }

  if (!response.ok) {
    const error = new Error((data && data.message) || `Erro HTTP ${response.status}`);
    error.status = response.status;
    error.code = data && data.code;
    error.details = data && data.details;
    throw error;
  }

  return data;
}

export function getDownloadUrl(anexoId) {
  return `${API_BASE_URL}/operacao/anexos/${encodeURIComponent(anexoId)}/download`;
}
