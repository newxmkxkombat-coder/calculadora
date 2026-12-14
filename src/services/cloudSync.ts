import { useSyncExternalStore } from 'react';
import { Backup, BACKUP_KEYS, applyBackup, buildBackup, describeBackup, validateBackup } from '../utils/backup';

/**
 * Copia automática en la nube (GitHub).
 *
 * Cómo funciona, en palabras simples:
 * 1. Cada vez que la app guarda algo tuyo en el teléfono, aquí nos enteramos ("vigilante").
 * 2. Esperamos unos segundos por si haces más cambios seguidos, y subimos UNA sola copia (datos.json).
 * 3. Si no hay internet, la copia queda "Pendiente de subir" y se sube sola cuando vuelva la señal.
 * 4. Nunca reemplazamos la copia de la nube ni los datos del teléfono sin preguntarte:
 *    si la nube ya tiene datos (celular nuevo) o cambió desde otro celular, te mostramos las dos y tú eliges.
 *
 * La llave (token) se guarda SOLO en este teléfono (localStorage), con un nombre que no entra en el respaldo.
 */

const OWNER = 'newxmkxkombat-coder';
const REPO = 'calculadora-datos';
const FILE_PATH = 'datos.json';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

/** Claves propias de la nube. No están en BACKUP_KEYS, así que nunca viajan dentro del respaldo. */
const TOKEN_KEY = 'driverAppCloudToken';
const STATE_KEY = 'driverAppCloudState';

/** Segundos que se espera después del último cambio antes de subir (para juntar varios cambios). */
const UPLOAD_DELAY_MS = 5000;
/** Si falla por la señal, se reintenta cada minuto. */
const RETRY_DELAY_MS = 60000;
/** GitHub no acepta archivos de más de 100 MB. Dejamos un margen. */
const MAX_FILE_BYTES = 90 * 1024 * 1024;

export type CloudStatus = 'off' | 'checking' | 'choose' | 'saved' | 'pending' | 'uploading' | 'error';

export interface CloudChoice {
  /** first: la nube ya tenía datos y este teléfono aún no se había conectado. changed: otro celular cambió la nube. */
  reason: 'first' | 'changed';
  cloud: Backup;
  cloudSha: string;
  cloudSummary: string;
  phoneSummary: string;
}

export interface CloudSnapshot {
  status: CloudStatus;
  online: boolean;
  lastSavedAt: string | null;
  fileSizeBytes: number | null;
  message: string | null;
  choice: CloudChoice | null;
}

interface SavedState {
  /** true cuando la nube y este teléfono ya están "de acuerdo" (sabemos qué versión de la nube tenemos). */
  linked: boolean;
  /** Identificador de la versión del archivo en GitHub; hace falta para actualizarlo sin pisar otra versión. */
  sha: string | null;
  /** Huella de los últimos datos subidos, para no subir lo mismo dos veces. */
  hash: string | null;
  /** Hay cambios en el teléfono que todavía no están en la nube. */
  pending: boolean;
  lastSavedAt: string | null;
  fileSizeBytes: number | null;
}

const EMPTY_STATE: SavedState = { linked: false, sha: null, hash: null, pending: false, lastSavedAt: null, fileSizeBytes: null };

// Guardamos las funciones originales del navegador antes de "vigilarlas".
const rawGet = Storage.prototype.getItem;
const rawSet = Storage.prototype.setItem;
const rawRemove = Storage.prototype.removeItem;

const readLocal = (key: string) => {
  try {
    return rawGet.call(localStorage, key);
  } catch {
    return null;
  }
};
const writeLocal = (key: string, value: string | null) => {
  try {
    if (value === null) rawRemove.call(localStorage, key);
    else rawSet.call(localStorage, key, value);
  } catch { /* sin almacenamiento */ }
};

let token: string | null = readLocal(TOKEN_KEY);
let state: SavedState = (() => {
  try {
    return { ...EMPTY_STATE, ...JSON.parse(readLocal(STATE_KEY) || '{}') };
  } catch {
    return { ...EMPTY_STATE };
  }
})();
let status: CloudStatus = 'off';
let message: string | null = null;
let choice: CloudChoice | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
/** Cuenta los cambios, para saber si hubo alguno nuevo mientras se subía. */
let changeCount = 0;

// --- Avisar a la pantalla cuando algo cambia ---
const listeners = new Set<() => void>();
let snapshot: CloudSnapshot = makeSnapshot();
function makeSnapshot(): CloudSnapshot {
  return {
    status,
    online: navigator.onLine,
    lastSavedAt: state.lastSavedAt,
    fileSizeBytes: state.fileSizeBytes,
    message,
    choice,
  };
}
const emit = () => {
  snapshot = makeSnapshot();
  listeners.forEach(listener => listener());
};
const setStatus = (next: CloudStatus, text: string | null = null) => {
  status = next;
  message = text;
  emit();
};
const saveState = (changes: Partial<SavedState>) => {
  state = { ...state, ...changes };
  writeLocal(STATE_KEY, JSON.stringify(state));
};

// --- Herramientas ---

/** Huella rápida de los datos (si cambia una sola letra, cambia la huella). */
const fingerprint = (data: Record<string, string>) => {
  const text = JSON.stringify(data);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length}-${(h >>> 0).toString(16)}`;
};

/** GitHub pide el archivo en base64 (texto seguro para enviar). Se hace por partes para archivos grandes. */
const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return { base64: btoa(binary), size: bytes.length };
};
const fromBase64 = (base64: string) => {
  const binary = atob(base64.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

class CloudError extends Error {
  constructor(public kind: 'network' | 'auth' | 'conflict' | 'other', text: string) {
    super(text);
  }
}

const github = async (url: string, init: RequestInit = {}, accept = 'application/vnd.github+json') => {
  if (!token) throw new CloudError('auth', 'Falta la llave.');
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: accept,
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new CloudError('network', 'Sin conexión a internet.');
  }
  return response;
};

const explainHttpError = async (response: Response): Promise<CloudError> => {
  let detail = '';
  try {
    detail = (await response.json())?.message ?? '';
  } catch { /* sin detalle */ }
  if (response.status === 401) return new CloudError('auth', 'La llave no es válida o ya venció. Crea una nueva y pégala otra vez.');
  if (response.status === 403 || response.status === 404) {
    return new CloudError('auth', `La llave no tiene permiso para escribir en ${REPO}. Revisa que elegiste ese repositorio y "Contents: Read and write".`);
  }
  if (response.status === 409 || (response.status === 422 && /sha/i.test(detail))) {
    return new CloudError('conflict', 'La copia de la nube cambió desde otro celular.');
  }
  if (response.status >= 500) return new CloudError('network', 'GitHub no responde ahora. Se reintentará solo.');
  return new CloudError('other', `GitHub respondió ${response.status}${detail ? `: ${detail}` : ''}.`);
};

/** Revisa que la llave sirva para el repositorio. */
const checkAccess = async () => {
  const response = await github(API);
  if (!response.ok) throw await explainHttpError(response);
  const repo = await response.json();
  if (repo?.permissions && repo.permissions.push === false) {
    throw new CloudError('auth', 'La llave solo puede leer. Cámbiala a "Contents: Read and write".');
  }
};

/**
 * Lee datos.json de la nube. Devuelve null si todavía no existe.
 * Hasta 1 MB, GitHub manda el contenido junto con la información del archivo.
 * Si pesa más (por ejemplo, por las fotos), lo manda vacío y hay que pedirlo aparte
 * por su "sha" (la API de blobs, que acepta hasta 100 MB).
 */
const readCloud = async (): Promise<{ backup: Backup; sha: string; size: number } | null> => {
  const response = await github(`${API}/contents/${FILE_PATH}`);
  if (response.status === 404) return null;
  if (!response.ok) throw await explainHttpError(response);
  const meta = await response.json();

  let text: string;
  if (meta.encoding === 'base64' && meta.content) {
    text = fromBase64(meta.content);
  } else {
    const blob = await github(`${API}/git/blobs/${meta.sha}`, {}, 'application/vnd.github.raw+json');
    if (!blob.ok) throw await explainHttpError(blob);
    text = await blob.text();
  }

  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CloudError('other', 'La copia de la nube está dañada (no se pudo leer).');
  }
  const problem = validateBackup(parsed);
  if (problem) throw new CloudError('other', `La copia de la nube: ${problem}`);
  return { backup: parsed as Backup, sha: meta.sha, size: meta.size };
};

/** Sube datos.json. Con sha, actualiza esa versión exacta; si otro celular la cambió, GitHub lo rechaza (no se pisa nada). */
const writeCloud = async (backup: Backup, sha: string | null) => {
  const { base64, size } = toBase64(JSON.stringify(backup, null, 2));
  if (size > MAX_FILE_BYTES) {
    throw new CloudError('other', `Tus datos pesan ${(size / 1048576).toFixed(0)} MB y GitHub solo acepta hasta 100 MB por archivo.`);
  }
  const response = await github(`${API}/contents/${FILE_PATH}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: `Copia automática ${new Date().toLocaleString('es-CO')}`,
      content: base64,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!response.ok) throw await explainHttpError(response);
  const result = await response.json();
  return { sha: result.content.sha as string, size };
};

const offerChoice = (reason: CloudChoice['reason'], cloud: { backup: Backup; sha: string }) => {
  choice = {
    reason,
    cloud: cloud.backup,
    cloudSha: cloud.sha,
    cloudSummary: `${describeBackup(cloud.backup)} · guardada el ${new Date(cloud.backup.exportedAt).toLocaleString('es-CO')}`,
    phoneSummary: describeBackup(buildBackup()),
  };
  setStatus('choose');
};

const handleError = (error: unknown) => {
  const e = error instanceof CloudError ? error : new CloudError('other', String((error as Error)?.message ?? error));
  if (e.kind === 'network') {
    setStatus('pending', navigator.onLine ? e.message : 'Sin internet. Se subirá sola cuando vuelva la señal.');
    schedule(RETRY_DELAY_MS);
  } else {
    setStatus('error', e.message);
  }
};

// --- Subir ---

const schedule = (delay: number) => {
  clearTimeout(timer);
  timer = setTimeout(() => void upload(), delay);
};

/** Sube los cambios pendientes (si hay). */
const upload = async () => {
  clearTimeout(timer);
  if (!token || !state.linked || busy || choice) return;
  if (!state.pending) {
    setStatus('saved');
    return;
  }
  if (!navigator.onLine) {
    setStatus('pending', 'Sin internet. Se subirá sola cuando vuelva la señal.');
    return;
  }

  const backup = buildBackup();
  const hash = fingerprint(backup.data);
  if (hash === state.hash) {
    saveState({ pending: false });
    setStatus('saved');
    return;
  }

  busy = true;
  const startedAt = changeCount;
  setStatus('uploading');
  try {
    const { sha, size } = await writeCloud(backup, state.sha);
    const changedMeanwhile = changeCount !== startedAt;
    saveState({ sha, hash, pending: changedMeanwhile, lastSavedAt: new Date().toISOString(), fileSizeBytes: size });
    busy = false;
    if (changedMeanwhile) {
      setStatus('pending');
      schedule(UPLOAD_DELAY_MS);
    } else {
      setStatus('saved');
    }
  } catch (error) {
    busy = false;
    if (error instanceof CloudError && error.kind === 'conflict') {
      try {
        const cloud = await readCloud();
        if (cloud) offerChoice('changed', cloud);
        else {
          // El archivo fue borrado en GitHub: se vuelve a crear con lo del teléfono (no se reemplaza nada).
          saveState({ sha: null });
          schedule(0);
        }
      } catch (readError) {
        handleError(readError);
      }
    } else {
      handleError(error);
    }
  }
};

/** Se llama cada vez que la app guarda o borra uno de tus datos. */
const onLocalChange = () => {
  changeCount++;
  if (!state.pending) saveState({ pending: true });
  if (token && state.linked && !choice) {
    if (!busy) setStatus('pending', navigator.onLine ? null : 'Sin internet. Se subirá sola cuando vuelva la señal.');
    schedule(UPLOAD_DELAY_MS);
  }
};

/** "Vigilante": se entera de cada dato que la app guarda, sin tener que cambiar el resto del código. */
const watchLocalStorage = () => {
  Storage.prototype.setItem = function (key: string, value: string) {
    if (this === localStorage && BACKUP_KEYS.includes(key)) {
      const before = rawGet.call(this, key);
      rawSet.call(this, key, value);
      if (before !== String(value)) onLocalChange();
      return;
    }
    rawSet.call(this, key, value);
  };
  Storage.prototype.removeItem = function (key: string) {
    if (this === localStorage && BACKUP_KEYS.includes(key)) {
      const before = rawGet.call(this, key);
      rawRemove.call(this, key);
      if (before !== null) onLocalChange();
      return;
    }
    rawRemove.call(this, key);
  };
};

// --- Conectar (pegar la llave) ---

const linkWithCloud = async () => {
  setStatus('checking');
  try {
    await checkAccess();
    const cloud = await readCloud();
    if (!cloud) {
      // La nube está vacía: se sube lo del teléfono (crear no reemplaza nada).
      saveState({ linked: true, sha: null, hash: null, pending: true });
      await upload();
      return;
    }
    if (state.sha && state.sha === cloud.sha) {
      // Es la misma versión que este teléfono subió (por ejemplo, cambiaste la llave): se sigue normal.
      saveState({ linked: true });
      await upload();
      return;
    }
    const phone = buildBackup();
    if (fingerprint(cloud.backup.data) === fingerprint(phone.data)) {
      // Son iguales: no hay nada que decidir.
      saveState({ linked: true, sha: cloud.sha, hash: fingerprint(phone.data), pending: false, fileSizeBytes: cloud.size, lastSavedAt: cloud.backup.exportedAt });
      setStatus('saved');
      return;
    }
    offerChoice('first', cloud);
  } catch (error) {
    if (error instanceof CloudError && error.kind === 'auth') {
      // Llave mala: se borra para que puedas pegar otra.
      token = null;
      writeLocal(TOKEN_KEY, null);
      saveState({ linked: false });
      setStatus('off', error.message);
      return;
    }
    handleError(error);
  }
};

export const connectCloud = async (newToken: string) => {
  const clean = newToken.trim();
  if (!clean) return;
  token = clean;
  writeLocal(TOKEN_KEY, clean);
  // Se recuerda qué versión de la nube tenía este teléfono, para no preguntar si solo cambiaste la llave.
  saveState({ linked: false });
  choice = null;
  await linkWithCloud();
};

/** Tú elegiste: traer la copia de la nube a este teléfono (reemplaza los datos del teléfono). */
export const chooseCloudCopy = () => {
  if (!choice) return;
  const { cloud, cloudSha } = choice;
  applyBackup(cloud);
  saveState({ linked: true, sha: cloudSha, hash: fingerprint(buildBackup().data), pending: false, lastSavedAt: cloud.exportedAt });
  choice = null;
  window.location.reload();
};

/** Tú elegiste: dejar en la nube lo que tiene este teléfono (reemplaza la copia de la nube). */
export const choosePhoneCopy = () => {
  if (!choice) return;
  saveState({ linked: true, sha: choice.cloudSha, hash: null, pending: true });
  choice = null;
  void upload();
};

/** Quita la llave de este teléfono. La copia en GitHub se queda intacta. */
export const disconnectCloud = () => {
  clearTimeout(timer);
  token = null;
  choice = null;
  writeLocal(TOKEN_KEY, null);
  saveState({ ...EMPTY_STATE });
  setStatus('off');
};

/** Subir ya, sin esperar (botón "Subir ahora"). */
export const uploadNow = () => {
  if (status === 'error' && !state.linked) return void linkWithCloud();
  if (status === 'error') setStatus('pending');
  void upload();
};

// --- Arranque ---

let started = false;
export const startCloudSync = () => {
  if (started) return;
  started = true;
  watchLocalStorage();

  window.addEventListener('online', () => {
    emit();
    if (state.linked) void upload();
    else if (token) void linkWithCloud();
  });
  window.addEventListener('offline', emit);
  // Al volver a la app, se intenta subir lo que haya quedado pendiente.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.pending && state.linked) void upload();
  });

  if (!token) return setStatus('off');
  if (!state.linked) return void linkWithCloud();
  if (state.pending) {
    setStatus('pending');
    schedule(1500);
  } else {
    setStatus('saved');
  }
};

/** Para que las pantallas muestren el estado de la nube y se actualicen solas. */
export const useCloudSync = () =>
  useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => snapshot
  );
