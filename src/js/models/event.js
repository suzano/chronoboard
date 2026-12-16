// Constantes do domínio: fonte única usada pelo editor, pela validação, pelo motor de tempo e pela exibição.
export const PALETTE = Object.freeze([
  '#facc15', // amarelo: cor padrão de avisos, sinais luminosos e letras
  '#ef4444', // vermelho: indica encerramento
  '#22c55e', // verde: indica andamento
  '#3b82f6', // azul
  '#a855f7', // roxo
  '#f97316', // laranja
  '#06b6d4', // ciano
  '#ffffff', // branco
]);

export const SIGNAL_TYPES = Object.freeze(['luminoso', 'som']); // tipos aceitos para sinais de aviso
export const ANCHORS = Object.freeze(['start', 'end']); // referência do aviso: início ou término do próprio bloco
export const SOUND_PRESETS = Object.freeze(['chime', 'alarm', 'bell']); // sons sintetizados pelo Web Audio, sem arquivos externos
export const DEFAULT_COLOR = PALETTE[0]; // cor inicial de novos itens
export const DEFAULT_SOUND_SOURCE = `preset:${SOUND_PRESETS[0]}`; // som inicial de sinais do tipo "som"
export const MAX_DURATION_SECONDS = 24 * 60 * 60; // limite de 24 horas para a soma dos blocos e para cada bloco

// Gera identificador único; usa randomUUID quando disponível e um fallback para navegadores antigos.
export function generateId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID(); // identificador universal, gerado pelo próprio navegador
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; // fallback com tempo e aleatoriedade
}

// Cria um sinal normalizado. A cor vale para "luminoso" e a fonte sonora vale para "som"; ambos os campos ficam presentes.
export function createSignal({
  type = 'luminoso',
  color = DEFAULT_COLOR,
  source = DEFAULT_SOUND_SOURCE,
} = {}) {
  return { type, color, source }; // o campo não usado pelo tipo atual fica presente, mas é ignorado pela validação
}

// Cria um aviso dentro de um bloco. Deslocamento negativo com âncora "end" significa antecedência ao término do bloco.
export function createWarning({
  anchor = 'end',
  offsetSeconds = -60,
  message = '',
  color = DEFAULT_COLOR,
  textColor = DEFAULT_COLOR,
  signal,
} = {}) {
  return {
    id: generateId(), // identificador estável para chaves de disparo e edição
    anchor, // início ou término do bloco que serve de referência
    offsetSeconds, // deslocamento em segundos a partir da âncora
    message, // texto exibido quando o aviso dispara
    color, // cor da marca exibida na barra do bloco
    textColor, // cor da letra da mensagem exibida na tela
    signal: createSignal(signal), // sinal disparado no instante do aviso
  };
}

// Cria um bloco interno com duração, mensagens de início e término, cor da letra e avisos aninhados.
// O bloco não tem sinal próprio nem cor de barra: a barra usa a cor do tema, e só os avisos disparam sinal.
export function createBlock({
  label = '',
  durationSeconds = 600,
  messageStart = '',
  messageEnd = '',
  messageColor = DEFAULT_COLOR,
  warnings = [],
} = {}) {
  return {
    id: generateId(), // identificador do bloco
    label, // rótulo exibido na barra e na contagem
    durationSeconds, // duração do bloco; o início é derivado da ordem na lista
    messageStart, // mensagem exibida ao iniciar o bloco
    messageEnd, // mensagem exibida ao terminar o bloco
    messageColor, // cor da letra das duas mensagens do bloco
    warnings: warnings.map((warning) => createWarning(warning)), // avisos que pertencem a este bloco
  };
}

// Soma as durações dos blocos internos. Valores ausentes ou não numéricos contam como zero; a validação aponta o erro do bloco.
export function sumBlockDurations(event) {
  return (event.blocks ?? []).reduce(
    (total, block) => total + (Number.isFinite(block?.durationSeconds) ? block.durationSeconds : 0), // soma só valores numéricos
    0,
  );
}

// Converte um aviso salvo no formato anterior: acrescenta a cor da letra padrão quando ela não existe.
function upgradeWarning(warning) {
  if (!warning || typeof warning !== 'object') return warning; // valor que não é objeto segue para a validação
  return {
    ...warning, // mantém os campos que continuam válidos
    textColor: PALETTE.includes(warning.textColor) ? warning.textColor : DEFAULT_COLOR, // cor da letra ausente recebe o padrão
  };
}

// Converte um bloco salvo no formato anterior: a mensagem antiga vira a de início e os campos removidos saem do objeto.
function upgradeBlock(block) {
  if (!block || typeof block !== 'object') return block; // valor que não é objeto segue para a validação
  const { message, color, signal, ...rest } = block; // "message", "color" e "signal" são campos da versão anterior e são descartados
  return {
    ...rest, // mantém id, rótulo, duração e avisos
    messageStart: typeof block.messageStart === 'string' ? block.messageStart : (typeof message === 'string' ? message : ''), // mensagem antiga vira mensagem de início
    messageEnd: typeof block.messageEnd === 'string' ? block.messageEnd : '', // o término não existia antes e começa vazio
    messageColor: PALETTE.includes(block.messageColor) ? block.messageColor : DEFAULT_COLOR, // cor da letra ausente recebe o padrão
    warnings: Array.isArray(block.warnings) ? block.warnings.map(upgradeWarning) : block.warnings, // avisos seguem a mesma atualização
  };
}

// Atualiza um evento salvo em qualquer versão anterior desta fase e recalcula a duração pela soma dos blocos. Não altera o objeto recebido.
export function normalizeEvent(event) {
  if (!event || typeof event !== 'object' || !Array.isArray(event.blocks)) return event; // sem lista de blocos não há o que atualizar
  const blocks = event.blocks.map(upgradeBlock); // cada bloco segue o formato atual
  return { ...event, blocks, durationSeconds: sumBlockDurations({ blocks }) }; // duração derivada dos blocos já atualizados
}

// Cria um evento. A duração não é informada: é sempre a soma das durações dos blocos internos.
export function createEvent({
  title = '',
  blocks = [],
  branding = {},
} = {}) {
  const normalizedBlocks = blocks.map((block) => createBlock(block)); // blocos sequenciais, cada um com id próprio
  return {
    id: generateId(), // identificador do evento
    title, // nome do evento exibido na tela
    durationSeconds: sumBlockDurations({ blocks: normalizedBlocks }), // derivada dos blocos, nunca digitada
    blocks: normalizedBlocks, // lista ordenada, que define a sequência de execução
    branding: {
      institutionLogoId: branding.institutionLogoId ?? null, // logo exibido no cabeçalho direito, ou null
      departmentLogoId: branding.departmentLogoId ?? null, // logo exibido no cabeçalho esquerdo, ou null
    },
  };
}

// Retorna o instante do aviso em segundos relativos ao início do próprio bloco.
export function resolveWarningSeconds(block, warning) {
  return warning.anchor === 'start'
    ? warning.offsetSeconds // âncora no início: o deslocamento já é relativo ao início do bloco
    : block.durationSeconds + warning.offsetSeconds; // âncora no término: soma a duração do bloco ao deslocamento negativo
}

// Calcula o intervalo de cada bloco em segundos relativos ao início do evento, em ordem sequencial.
export function layoutBlocks(event) {
  let cursor = 0; // posição acumulada, em segundos, desde o início do evento
  return event.blocks.map((block) => {
    const startSeconds = cursor; // o bloco começa onde o anterior terminou
    cursor += block.durationSeconds; // avança o cursor pela duração deste bloco
    return { block, startSeconds, endSeconds: cursor }; // par de instantes usado pelo motor e pela barra
  });
}
