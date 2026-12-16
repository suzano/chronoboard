import { normalizeEvent } from '../models/event.js';
import { validateEvent } from '../models/validation.js';
import { migrateEventV1, MIGRATION_STATUS } from '../models/migration.js';
import { exportMediaRecords, importMediaRecords, referencedMediaIds } from '../services/media-store.js';

export const FORMAT_ID = 'chronoboard-config'; // identificador que diferencia o arquivo de outros JSON
export const FORMAT_VERSION = 2; // versão atual: eventos com duração derivada, blocos, avisos e mídias embutidas
const LEGACY_VERSION = 1; // versão anterior, aceita apenas para importação e convertida pela migração

// Monta o conteúdo do backup: eventos na v2 e as mídias que eles referenciam, em base64.
export async function exportConfig(events) {
  const mediaIds = referencedMediaIds(events); // só as mídias em uso entram no backup
  const media = await exportMediaRecords(mediaIds); // lê o conteúdo de cada uma no IndexedDB
  const payload = {
    format: FORMAT_ID, // identifica o arquivo como backup do ChronoBoard
    version: FORMAT_VERSION, // versão do formato, usada pela importação para escolher o caminho
    exportedAt: new Date().toISOString(), // data do backup, para o operador identificar o mais recente
    events, // eventos na estrutura v2
    media, // mídias embutidas, para o arquivo ser autossuficiente
  };
  return JSON.stringify(payload, null, 2); // texto indentado, legível para conferência manual
}

// Lê o texto de um backup e devolve os eventos prontos para uso, sem gravar nada.
export function parseConfig(text) {
  let data;
  try {
    data = JSON.parse(text); // converte o texto em objeto; falha aqui significa arquivo corrompido
  } catch {
    return { ok: false, error: 'Arquivo não é um JSON válido.', events: [], media: [], rejected: 0, reasons: [] };
  }

  if (!data || typeof data !== 'object' || data.format !== FORMAT_ID) {
    return { ok: false, error: 'Arquivo não é uma configuração do ChronoBoard.', events: [], media: [], rejected: 0, reasons: [] };
  }

  if (data.version === LEGACY_VERSION) {
    return parseLegacy(data); // v1 passa pela migração, que preserva o original quando não converte
  }

  if (data.version !== FORMAT_VERSION) {
    return {
      ok: false,
      error: `Versão de configuração não suportada: ${data.version}.`,
      events: [],
      media: [],
      rejected: 0,
      reasons: [],
    };
  }

  if (!Array.isArray(data.events)) {
    return { ok: false, error: 'Lista de eventos ausente.', events: [], media: [], rejected: 0, reasons: [] };
  }

  const media = Array.isArray(data.media) ? data.media : []; // ausência de mídias não impede a leitura dos eventos
  const available = new Set(media.map((item) => item?.id)); // ids das mídias que o arquivo traz
  const events = []; // eventos aceitos
  const reasons = []; // motivos legíveis de cada evento recusado

  for (const item of data.events) {
    const event = normalizeEvent(item); // duração passa a ser a soma dos blocos, também em backups anteriores
    const errors = validateEvent(event); // validação completa da estrutura v2
    if (errors.length > 0) {
      reasons.push(...errors); // guarda o motivo para exibir ao operador
      continue;
    }
    const missing = [...referencedMediaIds([event])].filter((id) => !available.has(id)); // mídias referenciadas mas ausentes
    if (missing.length > 0) {
      reasons.push(`Evento "${event.title}": mídia referenciada não está no arquivo.`); // referência quebrada
      continue;
    }
    events.push(event); // evento aceito, já com a duração normalizada
  }

  return {
    ok: true,
    error: null,
    events,
    media, // mídias para o chamador gravar via restoreMedia
    rejected: data.events.length - events.length, // quantidade de eventos recusados
    reasons,
  };
}

// Converte um backup da v1 usando a migração. Eventos que a migração não converte ficam de fora, com o motivo.
function parseLegacy(data) {
  if (!Array.isArray(data.events)) {
    return { ok: false, error: 'Lista de eventos ausente.', events: [], media: [], rejected: 0, reasons: [] };
  }

  const events = []; // apenas conversões exatas e válidas
  const reasons = []; // motivos dos registros que não puderam ser convertidos
  for (const item of data.events) {
    const result = migrateEventV1(item); // migração com a regra de revisão manual
    if (result.status === MIGRATION_STATUS.MIGRATED) {
      events.push(result.event); // conversão exata entra na lista
    } else {
      reasons.push(...result.reasons); // os demais ficam de fora e o motivo vai ao operador
    }
  }

  return {
    ok: true,
    error: null,
    events,
    media: [], // a v1 não tinha mídias
    rejected: data.events.length - events.length,
    reasons,
  };
}

// Grava as mídias de um backup no IndexedDB. Deve ser chamada antes de salvar os eventos, para que nenhum evento aponte para mídia inexistente.
export async function restoreMedia(media) {
  return importMediaRecords(media); // devolve { imported, rejected }
}

// Gera o arquivo e dispara o download no navegador. Aguarda a leitura das mídias antes de criar o arquivo.
export async function downloadConfig(events, filename = 'chronoboard-backup.json') {
  const text = await exportConfig(events); // conteúdo completo, com mídias já lidas
  const blob = new Blob([text], { type: 'application/json' }); // arquivo JSON em memória
  const url = URL.createObjectURL(blob); // URL temporária apontando para o arquivo
  const link = document.createElement('a'); // âncora invisível usada para disparar o download
  link.href = url;
  link.download = filename; // nome sugerido ao salvar
  link.click(); // inicia o download
  setTimeout(() => URL.revokeObjectURL(url), 0); // libera a URL depois que o navegador iniciou o download
}
