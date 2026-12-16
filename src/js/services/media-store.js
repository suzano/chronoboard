import { generateId } from '../models/event.js';

// Limite por arquivo de mídia, definido em 2 MB para manter o arquivo de backup viável.
export const MEDIA_LIMIT_BYTES = 2 * 1024 * 1024;

// Tipos de mídia aceitos pelo sistema; a chave é o uso dado ao arquivo no evento.
export const MEDIA_KINDS = Object.freeze({
  LOGO: 'logo',   // imagem do cabeçalho da tela de exibição
  SOUND: 'sound', // som enviado pelo usuário para um sinal do tipo "som"
});

// Tipos MIME aceitos por categoria; o navegador informa o tipo com base na extensão do arquivo.
const ACCEPTED_MIME = Object.freeze({
  [MEDIA_KINDS.LOGO]: Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']),
  [MEDIA_KINDS.SOUND]: Object.freeze(['audio/mpeg', 'audio/mp3']),
});

const DB_NAME = 'chronoboard-media'; // banco separado do localStorage, para comportar binários
const DB_VERSION = 1;               // versão do esquema; aumente ao alterar as stores
const STORE = 'media';              // nome da store que guarda todos os registros de mídia

// Valida um arquivo antes da gravação; retorna a mensagem de erro para o operador ou null se estiver correto.
export function validateMediaFile(file, kind) {
  if (!file || typeof file.size !== 'number') return 'Arquivo inválido.'; // entrada que não é um arquivo
  const accepted = ACCEPTED_MIME[kind];
  if (!accepted) return 'Tipo de mídia desconhecido.'; // categoria fora das previstas
  if (file.size === 0) return 'Arquivo vazio.';
  if (file.size > MEDIA_LIMIT_BYTES) return 'Arquivo acima do limite de 2 MB.';

  if (kind === MEDIA_KINDS.SOUND) {
    // Alguns sistemas entregam o .mp3 com tipo vazio; nesse caso a extensão decide.
    const typeOk = accepted.includes(file.type) || file.type === '';
    if (!typeOk || !String(file.name).toLowerCase().endsWith('.mp3')) return 'Envie um arquivo .mp3.';
  } else if (!accepted.includes(file.type)) {
    return 'Formato de imagem não suportado (use PNG, JPG, WebP ou SVG).';
  }
  return null; // arquivo aprovado
}

let dbPromise = null; // conexão compartilhada, aberta uma única vez por página

// Abre (ou reaproveita) a conexão com o IndexedDB e cria a store na primeira execução.
export function openDb() {
  if (dbPromise) return dbPromise; // conexão já existente: reutiliza

  dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Armazenamento de mídia indisponível neste navegador.'));
      return;
    }
    const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' }); // chave primária é o id da mídia
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null; // permite nova tentativa numa próxima chamada
      reject(request.error);
    };
  });
  return dbPromise;
}

// Executa uma operação dentro de uma transação e resolve com o resultado quando a transação conclui.
function run(mode, action) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode); // transação do tipo leitura ou escrita
        const request = action(tx.objectStore(STORE)); // operação solicitada à store
        tx.oncomplete = () => resolve(request?.result ?? null); // só resolve após a conclusão, garantindo persistência
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('Transação de mídia abortada.'));
      }),
  );
}

// Grava um arquivo validado e devolve o id que o evento deve referenciar.
export async function saveMedia(file, kind) {
  const error = validateMediaFile(file, kind);
  if (error) throw new Error(error); // rejeita antes de qualquer escrita

  const record = {
    id: generateId(), // identificador usado nas referências do evento
    kind,
    name: String(file.name),
    mime: file.type || 'audio/mpeg', // completa o tipo vazio de .mp3 para que a importação aceite o registro depois
    size: file.size,
    createdAt: new Date().toISOString(), // data de envio, útil para auditoria do operador
    blob: file, // o próprio arquivo é armazenado como Blob
  };
  await run('readwrite', (store) => store.put(record));
  return record.id;
}

// Busca um registro pelo id; retorna null quando não existe, sem lançar erro.
export async function getMedia(id) {
  const record = await run('readonly', (store) => store.get(id));
  return record ?? null; // o IndexedDB devolve undefined para ausência
}

// Cria uma URL temporária para exibir a imagem ou tocar o som; quem chama deve revogá-la com URL.revokeObjectURL.
export async function objectUrlFor(id) {
  const record = await getMedia(id);
  return record ? URL.createObjectURL(record.blob) : null; // sem registro, não há URL a gerar
}

// Remove uma mídia pelo id. Chamar apenas após confirmar que nenhum evento a referencia.
export function deleteMedia(id) {
  return run('readwrite', (store) => store.delete(id));
}

// Lista os metadados de todas as mídias, opcionalmente filtradas por categoria.
export async function listMedia(kind = null) {
  const all = (await run('readonly', (store) => store.getAll())) ?? []; // todos os registros
  return kind ? all.filter((record) => record.kind === kind) : all; // filtra só quando solicitado
}

// Extrai do conjunto de eventos todos os ids de mídia que estão em uso.
export function referencedMediaIds(events) {
  const ids = new Set(); // conjunto evita duplicatas quando o mesmo arquivo é usado em vários sinais

  // Acrescenta o id quando a fonte do sinal é um upload.
  const addSoundSource = (signal) => {
    if (signal?.type === 'som' && typeof signal.source === 'string' && signal.source.startsWith('upload:')) {
      ids.add(signal.source.slice('upload:'.length)); // remove o prefixo e guarda só o id
    }
  };

  for (const event of Array.isArray(events) ? events : []) {
    const branding = event?.branding ?? {};
    if (branding.institutionLogoId) ids.add(branding.institutionLogoId); // logo da instituição
    if (branding.departmentLogoId) ids.add(branding.departmentLogoId);   // logo do departamento

    for (const block of event?.blocks ?? []) {
      addSoundSource(block.signal); // sinal do bloco
      for (const warning of block.warnings ?? []) {
        addSoundSource(warning.signal); // sinal de cada aviso do bloco
      }
    }
  }
  return ids;
}

// Lista as mídias gravadas que nenhum evento referencia. Não apaga nada: a decisão de remover é do operador.
export async function findOrphanMedia(events) {
  const used = referencedMediaIds(events); // ids em uso pelos eventos atuais
  const all = await listMedia();           // todas as mídias gravadas
  return all.filter((record) => !used.has(record.id)); // gravadas e sem nenhuma referência
}

// Converte um Blob em texto base64 para inclusão no backup JSON, em blocos para não estourar a pilha.
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer()); // conteúdo binário do arquivo
  const CHUNK = 0x8000; // 32 KB por bloco evita o limite de argumentos de String.fromCharCode
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK)); // acumula os caracteres de cada bloco
  }
  return btoa(binary); // codifica o binário em texto seguro para JSON
}

// Reconstrói um Blob a partir do texto base64 gravado no backup.
export function base64ToBlob(base64, mime) {
  const binary = atob(base64); // decodifica o texto para uma string binária
  const bytes = new Uint8Array(binary.length); // buffer do tamanho exato
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i); // copia byte a byte para o buffer
  }
  return new Blob([bytes], { type: mime }); // cria o arquivo com o tipo MIME original
}

// Prepara as mídias referenciadas para o backup, com dados em base64 e metadados.
export async function exportMediaRecords(ids) {
  const out = []; // registros serializáveis para o JSON
  for (const id of ids) {
    const record = await getMedia(id);
    if (!record) continue; // referência sem arquivo gravado não entra no backup
    out.push({
      id: record.id,
      kind: record.kind,
      name: record.name,
      mime: record.mime,
      size: record.size,
      createdAt: record.createdAt,
      data: await blobToBase64(record.blob), // conteúdo do arquivo em texto
    });
  }
  return out;
}

// Restaura mídias do backup; registros inválidos são contados e ignorados, sem interromper os demais.
export async function importMediaRecords(records) {
  let imported = 0; // quantidade gravada com sucesso
  let rejected = 0; // quantidade descartada por inconsistência

  for (const item of Array.isArray(records) ? records : []) {
    const accepted = ACCEPTED_MIME[item?.kind] ?? [];
    const looksValid =
      typeof item?.id === 'string' &&
      accepted.includes(item.mime) &&
      typeof item.data === 'string' &&
      Number.isInteger(item.size) &&
      item.size > 0 &&
      item.size <= MEDIA_LIMIT_BYTES;
    if (!looksValid) {
      rejected += 1; // metadados inconsistentes: não grava
      continue;
    }

    let blob;
    try {
      blob = base64ToBlob(item.data, item.mime); // decodifica o conteúdo
    } catch {
      rejected += 1; // base64 malformado não pode ser decodificado
      continue;
    }
    if (blob.size !== item.size) {
      rejected += 1; // tamanho decodificado diferente do declarado indica corrupção
      continue;
    }

    await run('readwrite', (store) =>
      store.put({
        id: item.id,               // mantém o id original para que as referências do evento continuem válidas
        kind: item.kind,
        name: typeof item.name === 'string' ? item.name : '',
        mime: item.mime,
        size: blob.size,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        blob,
      }),
    );
    imported += 1;
  }
  return { imported, rejected };
}
