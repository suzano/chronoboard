import { createBlock, createEvent, createSignal, createWarning, DEFAULT_COLOR, resolveWarningSeconds } from './event.js';
import { validateEvent } from './validation.js';

// Resultados possíveis da migração. Os dois últimos preservam o registro original, que nunca é apagado.
export const MIGRATION_STATUS = Object.freeze({
  MIGRATED: 'migrated', // convertido automaticamente para a estrutura atual
  REVIEW: 'review',     // exige ajuste manual do operador no editor
  INVALID: 'invalid',   // sem horários utilizáveis; mantido apenas como registro
});

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/; // formato HH:MM aceito pela v1

// Converte "HH:MM" em segundos desde a meia-noite; retorna null quando o formato não é válido.
function timeToSeconds(value) {
  if (typeof value !== 'string') return null; // valor ausente ou não textual não pode ser convertido
  const match = TIME_RE.exec(value); // testa o formato estrito
  if (!match) return null; // formato fora do padrão da v1
  return Number(match[1]) * 3600 + Number(match[2]) * 60; // horas e minutos convertidos para segundos
}

// Converte um aviso da v1 em aviso da estrutura atual, com deslocamento de minutos para segundos.
// O sinal "bip" vira sinal luminoso, e a cor da letra recebe o padrão, pois a v1 não tinha essa opção.
function convertWarning(oldWarning) {
  return createWarning({
    anchor: oldWarning.anchor === 'start' ? 'start' : 'end', // qualquer valor diferente de "start" vira "end"
    offsetSeconds: (oldWarning.offsetMinutes ?? 0) * 60, // minutos viram segundos, mantendo o sinal de antecedência
    message: typeof oldWarning.message === 'string' ? oldWarning.message : '', // mensagem vazia se ausente
    color: DEFAULT_COLOR, // a v1 não tinha cor de barra para o aviso
    textColor: DEFAULT_COLOR, // a v1 não tinha cor de letra
    signal: oldWarning.signal === 'som'
      ? createSignal({ type: 'som' })       // som mantém o tipo; a fonte cai no predefinido padrão
      : createSignal({ type: 'luminoso' }), // "bip" e valores desconhecidos viram sinal luminoso
  });
}

// Converte os horários de um bloco da v1 em um bloco da estrutura atual com duração relativa.
// O sinal do bloco da v1 é descartado, pois a estrutura atual não tem sinal de bloco; a mensagem vira a de início.
function convertBlock(oldBlock, startSeconds, endSeconds) {
  return createBlock({
    label: typeof oldBlock.label === 'string' ? oldBlock.label : '', // rótulo preservado quando existe
    durationSeconds: endSeconds - startSeconds, // duração derivada do intervalo absoluto
    messageStart: typeof oldBlock.message === 'string' ? oldBlock.message : '', // mensagem da v1 vira a de início
    messageEnd: '', // a v1 não tinha mensagem de término
    messageColor: DEFAULT_COLOR, // a v1 não tinha cor de letra
    warnings: [], // blocos da v1 não tinham avisos aninhados
  });
}

// Confirma que os blocos reais formam uma cadeia contínua, sem lacuna nem sobreposição, cobrindo todo o período do evento.
function isContiguous(parsed, eventStart, eventEnd) {
  // Qualquer bloco sem horário válido ou com término não posterior ao início invalida a cadeia.
  if (parsed.some((p) => p.start === null || p.end === null || p.end <= p.start)) return false;

  const sorted = [...parsed].sort((a, b) => a.start - b.start); // ordena pelo início para verificar a sequência
  let cursor = eventStart; // posição esperada do próximo bloco, começando no início do evento
  for (const p of sorted) {
    if (p.start !== cursor) return false; // lacuna ou sobreposição: a estrutura atual não representa isso
    cursor = p.end; // o próximo bloco deve começar exatamente onde este termina
  }
  return cursor === eventEnd; // os blocos precisam cobrir o período até o término do evento
}

// Migra um evento da v1 e devolve sempre o registro original junto do resultado.
export function migrateEventV1(oldEvent) {
  // Monta o resultado padronizado; o original é sempre incluído para que nada se perca.
  const result = (status, event = null, reasons = []) => ({ status, event, original: oldEvent, reasons });

  if (!oldEvent || typeof oldEvent !== 'object') {
    return result(MIGRATION_STATUS.INVALID, null, ['Registro não é um objeto.']); // entrada inutilizável
  }

  const eventStart = timeToSeconds(oldEvent.start); // início do evento em segundos
  const eventEnd = timeToSeconds(oldEvent.end); // término do evento em segundos
  if (eventStart === null || eventEnd === null || eventEnd <= eventStart) {
    return result(MIGRATION_STATUS.INVALID, null, ['Horários de início e término inválidos.']); // sem período não há duração
  }

  const durationSeconds = eventEnd - eventStart; // período total do evento na v1
  const oldWarnings = Array.isArray(oldEvent.warnings) ? oldEvent.warnings : []; // avisos soltos da v1
  const oldBlocks = Array.isArray(oldEvent.blocks) ? oldEvent.blocks : []; // blocos reais da v1

  // Avisos soltos com blocos reais: a intenção do operador não pode ser inferida, então vai para revisão.
  if (oldWarnings.length > 0 && oldBlocks.length > 0) {
    return result(MIGRATION_STATUS.REVIEW, null, [
      'Avisos soltos coexistem com blocos reais; o operador precisa definir em qual bloco cada aviso fica.',
    ]);
  }

  let blocks; // blocos da estrutura atual a serem montados

  if (oldBlocks.length > 0) {
    // Converte os horários antes de decidir, mantendo o registro original intacto.
    const parsed = oldBlocks.map((block) => ({
      raw: block, // referência ao bloco original
      start: timeToSeconds(block?.start), // início em segundos ou null
      end: timeToSeconds(block?.end), // término em segundos ou null
    }));

    if (!isContiguous(parsed, eventStart, eventEnd)) {
      return result(MIGRATION_STATUS.REVIEW, null, [
        'Os blocos têm lacunas, sobreposição ou não cobrem todo o período do evento; é preciso sequenciá-los para que somem a duração.',
      ]);
    }

    blocks = [...parsed]
      .sort((a, b) => a.start - b.start) // ordem cronológica
      .map((p) => convertBlock(p.raw, p.start, p.end)); // cada bloco vira um bloco atual com duração relativa
  } else {
    // Sem blocos reais, o evento inteiro vira um bloco geral, que carrega os avisos soltos, se houver.
    blocks = [
      createBlock({
        label: 'Geral', // rótulo neutro para o bloco que representa o evento inteiro
        durationSeconds, // cobre todo o período
        messageStart: '', // a v1 não tinha mensagem de bloco
        messageEnd: '',
        messageColor: DEFAULT_COLOR,
        warnings: oldWarnings.map((warning) => convertWarning(warning)), // avisos migrados para dentro do bloco
      }),
    ];
  }

  // A duração não é passada: createEvent a calcula a partir dos blocos já montados.
  const candidate = createEvent({
    title: typeof oldEvent.title === 'string' ? oldEvent.title : '', // título preservado
    blocks, // blocos sequenciais da estrutura atual
    branding: {}, // a v1 não tinha logos
  });

  // Última barreira: se a validação recusar o resultado, o evento volta para revisão com o motivo exato.
  const errors = validateEvent(candidate);
  if (errors.length > 0) {
    return result(MIGRATION_STATUS.REVIEW, null, errors); // o motivo exato fica visível ao operador
  }

  return result(MIGRATION_STATUS.MIGRATED, candidate); // conversão exata e válida
}

// Migra uma lista de eventos e separa os resultados por status, para que o armazenamento trate cada grupo.
export function migrateAll(list) {
  const summary = { migrated: [], review: [], invalid: [] }; // grupos de resultado
  const bucket = {
    [MIGRATION_STATUS.MIGRATED]: 'migrated', // status convertido vai para o grupo "migrated"
    [MIGRATION_STATUS.REVIEW]: 'review', // status de revisão vai para o grupo "review"
    [MIGRATION_STATUS.INVALID]: 'invalid', // status inválido vai para o grupo "invalid"
  };

  for (const item of Array.isArray(list) ? list : []) {
    const result = migrateEventV1(item); // migra cada registro de forma independente
    summary[bucket[result.status]].push(result); // coloca o resultado no grupo correspondente
  }
  return summary;
}
