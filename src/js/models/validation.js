import {
  ANCHORS,
  MAX_DURATION_SECONDS,
  PALETTE,
  SIGNAL_TYPES,
  SOUND_PRESETS,
  resolveWarningSeconds,
  sumBlockDurations,
} from './event.js';

const PRESET_PREFIX = 'preset:'; // prefixo de sons predefinidos
const UPLOAD_PREFIX = 'upload:'; // prefixo de sons enviados pelo usuário, referenciados por id no IndexedDB

// Verifica se o valor é inteiro, com o mesmo critério para duração e deslocamento.
const isInt = (value) => Number.isInteger(value);

// Verifica se a duração está no intervalo permitido de 1 segundo a 24 horas.
const isValidDuration = (value) => isInt(value) && value >= 1 && value <= MAX_DURATION_SECONDS;

// Aceita referência de logo nula (sem logo) ou um identificador de texto não vazio.
const isLogoRef = (value) => value === null || (typeof value === 'string' && value.length > 0);

// Confirma se a fonte sonora é um predefinido conhecido ou um upload com identificador.
export function isSoundSource(source) {
  if (typeof source !== 'string') return false; // fonte que não é texto não pode ser resolvida
  if (source.startsWith(PRESET_PREFIX)) {
    return SOUND_PRESETS.includes(source.slice(PRESET_PREFIX.length)); // o nome precisa constar na lista fixa
  }
  if (source.startsWith(UPLOAD_PREFIX)) {
    return source.length > UPLOAD_PREFIX.length; // o identificador do upload não pode ser vazio
  }
  return false; // qualquer outro formato não é aceito
}

// Valida um sinal conforme o tipo: cor da paleta para luminoso, fonte sonora válida para som.
export function validateSignal(signal, label) {
  if (!signal || typeof signal !== 'object') {
    return [`${label}: sinal inválido.`]; // sinal ausente ou malformado interrompe as demais checagens
  }
  if (!SIGNAL_TYPES.includes(signal.type)) {
    return [`${label}: tipo de sinal inválido.`]; // tipo fora de "luminoso" e "som"
  }

  const errors = [];
  if (signal.type === 'luminoso' && !PALETTE.includes(signal.color)) {
    errors.push(`${label}: cor do sinal luminoso fora da paleta.`); // cor livre fugiria da paleta aprovada
  }
  if (signal.type === 'som' && !isSoundSource(signal.source)) {
    errors.push(`${label}: som inválido (escolha um predefinido ou envie um arquivo).`);
  }
  return errors;
}

// Valida um aviso e confere se seu instante cai dentro do intervalo do bloco que o contém.
function validateWarning(warning, block, label) {
  if (!warning || typeof warning !== 'object') {
    return [`${label}: aviso inválido.`]; // aviso que não é objeto não pode ser avaliado
  }

  const errors = [];
  if (!ANCHORS.includes(warning.anchor)) {
    errors.push(`${label}: âncora inválida.`); // âncora deve ser início ou término do bloco
  }
  if (!isInt(warning.offsetSeconds)) {
    errors.push(`${label}: deslocamento deve ser um número inteiro de segundos.`); // fração de segundo não é aceita
  }
  if (typeof warning.message !== 'string') {
    errors.push(`${label}: mensagem inválida.`); // mensagem precisa ser texto, mesmo que vazia
  }
  if (!PALETTE.includes(warning.color)) {
    errors.push(`${label}: cor da barra fora da paleta.`); // marca na barra só usa cores aprovadas
  }
  if (!PALETTE.includes(warning.textColor)) {
    errors.push(`${label}: cor da letra fora da paleta.`); // letra da mensagem só usa cores aprovadas
  }
  errors.push(...validateSignal(warning.signal, label)); // reutiliza a regra de sinal

  // A checagem de intervalo só faz sentido quando âncora e deslocamento já são válidos.
  if (errors.length === 0) {
    const at = resolveWarningSeconds(block, warning); // instante relativo ao início do bloco
    if (at < 0 || at > block.durationSeconds) {
      errors.push(`${label}: horário fora do período do bloco.`); // aviso não pode disparar fora do bloco
    }
  }
  return errors;
}

// Valida um bloco interno: rótulo, duração, mensagens, cor da letra e todos os avisos aninhados.
function validateBlock(block, index) {
  const label = `Bloco ${index + 1}`; // rótulo legível para mensagens de erro

  if (!block || typeof block !== 'object') {
    return [`${label}: bloco inválido.`]; // bloco que não é objeto não tem como ser validado
  }

  const errors = [];
  if (typeof block.label !== 'string' || block.label.trim() === '') {
    errors.push(`${label}: rótulo é obrigatório.`); // o rótulo identifica o bloco na barra e na contagem
  }
  if (!isValidDuration(block.durationSeconds)) {
    errors.push(`${label}: duração deve ser de 1 segundo a 24 horas.`);
    return errors; // sem duração válida, os avisos não podem ser comparados ao intervalo do bloco
  }
  if (typeof block.messageStart !== 'string') {
    errors.push(`${label}: mensagem ao iniciar inválida.`); // mensagem de início precisa ser texto
  }
  if (typeof block.messageEnd !== 'string') {
    errors.push(`${label}: mensagem ao terminar inválida.`); // mensagem de término precisa ser texto
  }
  if (!PALETTE.includes(block.messageColor)) {
    errors.push(`${label}: cor da letra fora da paleta.`); // as duas mensagens usam a mesma cor da paleta
  }

  if (!Array.isArray(block.warnings)) {
    errors.push(`${label}: lista de avisos ausente.`); // sem a lista não há avisos a validar
    return errors;
  }
  block.warnings.forEach((warning, i) => {
    errors.push(...validateWarning(warning, block, `${label} - Aviso ${i + 1}`)); // cada aviso é checado no seu bloco
  });
  return errors;
}

// Valida o evento: título, logos, ao menos um bloco, validade de cada bloco e duração igual à soma dos blocos.
export function validateEvent(event) {
  if (!event || typeof event !== 'object') {
    return ['Evento inválido.']; // entrada que não é objeto não segue para as demais regras
  }

  const errors = [];
  if (typeof event.title !== 'string' || event.title.trim() === '') {
    errors.push('Título é obrigatório.');
  }

  if (!event.branding || typeof event.branding !== 'object') {
    errors.push('Configuração de logos inválida.');
  } else {
    if (!isLogoRef(event.branding.institutionLogoId)) {
      errors.push('Logo da instituição inválido.'); // referência deve ser nula ou um identificador
    }
    if (!isLogoRef(event.branding.departmentLogoId)) {
      errors.push('Logo do departamento inválido.');
    }
  }

  if (!Array.isArray(event.blocks)) {
    errors.push('Lista de blocos ausente.');
    return errors; // sem a lista não há como somar durações
  }
  if (event.blocks.length === 0) {
    errors.push('Informe ao menos um bloco interno.'); // o evento precisa de pelo menos um bloco para existir
  }

  event.blocks.forEach((block, index) => {
    errors.push(...validateBlock(block, index)); // cada bloco é validado de forma independente
  });

  const total = sumBlockDurations(event); // soma das durações dos blocos, ignorando valores inválidos
  if (event.durationSeconds !== total) {
    errors.push('A duração do evento deve ser igual à soma das durações dos blocos.'); // divergência indica edição manual
  }
  if (total > MAX_DURATION_SECONDS) {
    errors.push('A soma das durações dos blocos excede 24 horas.'); // limite máximo do evento
  }
  return errors;
}

// Atalho booleano usado por armazenamento e importação para descartar eventos inválidos.
export function isValidEvent(event) {
  return validateEvent(event).length === 0;
}
