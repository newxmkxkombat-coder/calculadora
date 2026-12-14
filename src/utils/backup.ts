import { STORAGE_KEYS } from '../constants';

/**
 * Funciones del respaldo, compartidas por el botón "Descargar/Restaurar" y por la copia en la nube.
 * Así las dos usan exactamente las mismas claves y las mismas reglas.
 */

/** Tus datos: si faltan en un respaldo, al restaurar se borran (el respaldo manda). */
const DATA_KEYS = [
  STORAGE_KEYS.history,
  STORAGE_KEYS.config,
  STORAGE_KEYS.documents,
  STORAGE_KEYS.maintenance,
  STORAGE_KEYS.customTypes,
  STORAGE_KEYS.passengerDeduction,
  STORAGE_KEYS.pocket,
  STORAGE_KEYS.pocketWords,
  STORAGE_KEYS.pocketCategories,
];

/**
 * Extras: el día a medio llenar, el tema y el tamaño de la app.
 * Si un respaldo viejo no los trae, al restaurar se dejan como están (no se borran).
 */
const EXTRA_KEYS: string[] = [STORAGE_KEYS.draft, STORAGE_KEYS.theme, STORAGE_KEYS.zoom];

/** Datos que se guardan en el respaldo (las mismas claves que usa la app en el teléfono). */
export const BACKUP_KEYS: string[] = [...DATA_KEYS, ...EXTRA_KEYS];

/** Claves que deben contener una lista; el resto es un objeto o un texto. */
const ARRAY_KEYS: string[] = [STORAGE_KEYS.history, STORAGE_KEYS.documents, STORAGE_KEYS.maintenance, STORAGE_KEYS.customTypes, STORAGE_KEYS.pocket, STORAGE_KEYS.pocketCategories];

/** Claves que guardan texto suelto (no JSON). */
const PLAIN_TEXT_KEYS: string[] = [STORAGE_KEYS.passengerDeduction, STORAGE_KEYS.theme, STORAGE_KEYS.zoom];

export const BACKUP_APP_ID = 'mi-ganancia';

export interface Backup {
  app: string;
  version: number;
  exportedAt: string;
  data: Record<string, string>;
}

export const buildBackup = (): Backup => {
  const data: Record<string, string> = {};
  for (const key of BACKUP_KEYS) {
    const value = localStorage.getItem(key);
    if (value !== null) data[key] = value;
  }
  return { app: BACKUP_APP_ID, version: 1, exportedAt: new Date().toISOString(), data };
};

/** Devuelve un texto de error si el archivo no es un respaldo válido, o null si todo está bien. */
export const validateBackup = (parsed: any): string | null => {
  if (!parsed || parsed.app !== BACKUP_APP_ID || typeof parsed.data !== 'object' || parsed.data === null) {
    return 'Este archivo no parece un respaldo de Mi Ganancia.';
  }
  for (const [key, value] of Object.entries(parsed.data)) {
    if (!BACKUP_KEYS.includes(key) || typeof value !== 'string') return 'El respaldo tiene datos desconocidos.';
    if (PLAIN_TEXT_KEYS.includes(key)) continue;
    try {
      const content = JSON.parse(value);
      if (ARRAY_KEYS.includes(key) && !Array.isArray(content)) return 'El respaldo está dañado (formato de lista incorrecto).';
    } catch {
      return 'El respaldo está dañado (no se pudo leer).';
    }
  }
  return null;
};

/** Escribe en el teléfono los datos de un respaldo ya validado. */
export const applyBackup = (backup: Backup) => {
  for (const key of BACKUP_KEYS) {
    if (key in backup.data) localStorage.setItem(key, backup.data[key]);
    else if (!EXTRA_KEYS.includes(key)) localStorage.removeItem(key);
  }
};

/** Resumen corto para comparar dos copias: "12 días, 3 documentos, 5 mantenimientos". */
export const describeBackup = (backup: Backup): string => {
  const count = (key: string) => {
    try {
      const list = JSON.parse(backup.data[key] ?? '[]');
      return Array.isArray(list) ? list.length : 0;
    } catch {
      return 0;
    }
  };
  const days = count(STORAGE_KEYS.history);
  const docs = count(STORAGE_KEYS.documents);
  const maint = count(STORAGE_KEYS.maintenance);
  return `${days} ${days === 1 ? 'día' : 'días'}, ${docs} ${docs === 1 ? 'documento' : 'documentos'}, ${maint} ${maint === 1 ? 'mantenimiento' : 'mantenimientos'}`;
};
