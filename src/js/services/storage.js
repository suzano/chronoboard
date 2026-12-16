import { normalizeEvent } from '../models/event.js';
import { isValidEvent } from '../models/validation.js';

export const STORAGE_KEY = 'chronoboard:events:v1'; // chave mantida da versão anterior, para que a migração encontre os dados existentes

// Obtém o objeto de armazenamento local, ou null quando o navegador o bloqueia (modo privado ou política de sites).
function getStore() {
  try {
    return globalThis.localStorage ?? null; // acesso pode lançar erro em alguns navegadores, por isso fica dentro do try
  } catch {
    return null; // sem armazenamento, o chamador recebe null e decide como avisar o operador
  }
}

// Lê o conteúdo bruto da chave. Retorna null se o armazenamento estiver indisponível ou o JSON não puder ser lido.
function readRaw() {
  const store = getStore();
  if (!store) return null; // sem armazenamento não há o que ler

  try {
    const raw = store.getItem(STORAGE_KEY); // texto gravado na chave, ou null se a chave não existe
    if (!raw) return []; // chave ausente ou vazia equivale a nenhum evento salvo
    const parsed = JSON.parse(raw); // converte o texto em estrutura
    return Array.isArray(parsed) ? parsed : null; // só uma lista é aceita como conjunto de eventos
  } catch {
    return null; // JSON corrompido: o chamador não deve sobrescrever o conteúdo
  }
}

// Carrega os eventos válidos. A duração é recalculada a partir dos blocos antes da validação, para aceitar dados anteriores.
export function loadEvents() {
  const raw = readRaw(); // conteúdo bruto do armazenamento
  if (raw === null) return []; // armazenamento ilegível: nada é carregado
  return raw.map((item) => normalizeEvent(item)).filter(isValidEvent); // normaliza cada item e mantém só os válidos
}

// Grava a lista completa de eventos. Retorna false quando o navegador recusa a gravação, por exemplo por falta de espaço.
export function saveEvents(events) {
  const store = getStore();
  if (!store) return false; // sem armazenamento não há gravação possível

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(events)); // serializa e grava a lista inteira
    return true;
  } catch {
    return false; // cota excedida ou erro de gravação: o chamador avisa o operador
  }
}

// Lê a lista bruta, sem filtrar, para que nenhum registro seja perdido ao gravar de novo.
export function readAllRaw() {
  return readRaw() ?? []; // quando ilegível, devolve lista vazia sem apagar o conteúdo original
}
