import { DEFAULT_COLOR, SIGNAL_TYPES, SOUND_PRESETS } from '../models/event.js'; // constantes v2 usadas para validar sinais e cor padrão
import { getMedia } from './media-store.js'; // leitura do arquivo .mp3 enviado pelo operador

const FLASH_CLASS = 'alerta-luminosa'; // classe aplicada ao body enquanto o alerta está aceso (definida no CSS)
const FLASH_MS = 1500; // duração do alerta luminoso na tela
const PRESET_PREFIX = 'preset:'; // prefixo dos sons predefinidos na fonte do sinal
const UPLOAD_PREFIX = 'upload:'; // prefixo dos sons enviados, seguido do id no IndexedDB

let audioCtx = null; // contexto de áudio, criado uma única vez e somente após um gesto do usuário
let flashTimer = null; // temporizador que apaga o alerta luminoso
const uploadBuffers = new Map(); // id do upload -> Promise<AudioBuffer>, para decodificar cada arquivo uma só vez

// Cria ou retoma o contexto de áudio. Deve ser chamada dentro de um clique, pois os navegadores bloqueiam som sem gesto.
export function unlockAudio() {
  try {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext; // classe do Web Audio, com fallback para navegadores antigos
    if (!Ctx) return false; // navegador sem Web Audio: o alerta visual assume
    audioCtx ??= new Ctx(); // cria o contexto na primeira chamada
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {}); // retoma o contexto; falha aqui cai no alerta visual, então não é tratada como erro
    }
    return audioCtx.state === 'running'; // confirma se o som de fato pode tocar agora
  } catch {
    return false; // qualquer falha inesperada resulta em alerta visual
  }
}

// Indica se o áudio está pronto para tocar.
function audioReady() {
  return audioCtx !== null && audioCtx.state === 'running';
}

// Gera um tom senoidal ou quadrado com envelope de decaimento exponencial, usado nos sons predefinidos.
function tone(frequency, offsetSeconds, durationSeconds, type = 'sine') {
  const t0 = audioCtx.currentTime + offsetSeconds; // instante de início do tom no relógio do contexto
  const osc = audioCtx.createOscillator(); // gerador de onda
  const gain = audioCtx.createGain(); // controle de volume do tom
  osc.type = type; // forma da onda: senoidal para tons suaves, quadrada para alarme
  osc.frequency.value = frequency; // altura do tom em hertz
  gain.gain.setValueAtTime(0.3, t0); // volume inicial moderado para não assustar a sala
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + durationSeconds); // decai até quase zero ao fim do tom
  osc.connect(gain).connect(audioCtx.destination); // gerador -> volume -> saída de áudio
  osc.start(t0); // começa no instante calculado
  osc.stop(t0 + durationSeconds); // para ao fim do envelope
}

// Padrões dos sons predefinidos. As chaves precisam coincidir com SOUND_PRESETS do modelo.
const PRESET_PATTERNS = {
  chime: () => {
    tone(784, 0, 0.6); // primeira nota do carrilhão
    tone(1047, 0.35, 0.8); // segunda nota, mais aguda, logo após a primeira
  },
  alarm: () => {
    [0, 0.4, 0.8].forEach((offset) => tone(880, offset, 0.25, 'square')); // três pulsos curtos e intensos
  },
  bell: () => {
    tone(660, 0, 1.6); // tom fundamental do sino, com decaimento longo
    tone(1320, 0, 1.0); // harmônico que dá o timbre metálico
  },
};

// Acende o alerta luminoso na cor informada. Sobrescreve apenas a variável --flash, sem mexer na folha de estilos.
function flashScreen(color) {
  const root = globalThis.document?.documentElement; // elemento raiz, onde a variável de cor é definida
  const body = globalThis.document?.body; // corpo da página, que recebe a classe de alerta
  if (!root || !body) return false; // sem DOM não há o que acender

  root.style.setProperty('--flash', color); // troca a cor do alerta pela cor escolhida no sinal
  body.classList.add(FLASH_CLASS); // ativa o estilo de alerta do CSS
  clearTimeout(flashTimer); // reinicia a contagem caso um alerta anterior ainda esteja aceso
  flashTimer = setTimeout(() => {
    body.classList.remove(FLASH_CLASS); // desliga o alerta
    root.style.removeProperty('--flash'); // volta à cor definida na folha de estilos
  }, FLASH_MS);
  return true;
}

// Carrega e decodifica um arquivo enviado, uma única vez por id. Falhas não ficam em cache, para permitir nova tentativa.
function loadUpload(id) {
  if (!uploadBuffers.has(id)) {
    const promise = (async () => {
      const record = await getMedia(id); // registro gravado no IndexedDB
      if (!record) throw new Error('Arquivo de som não encontrado.'); // mídia removida ou ausente
      const bytes = await record.blob.arrayBuffer(); // conteúdo binário do .mp3
      return audioCtx.decodeAudioData(bytes); // decodificação para um buffer reproduzível
    })();
    promise.catch(() => uploadBuffers.delete(id)); // remove do cache quem falhou, sem afetar quem aguarda
    uploadBuffers.set(id, promise); // guarda a promessa para reaproveitar nas próximas vezes
  }
  return uploadBuffers.get(id);
}

// Toca um som enviado; se falhar, mostra o alerta visual para o aviso não passar em branco.
async function playUpload(id, fallbackColor) {
  try {
    const buffer = await loadUpload(id); // obtém o áudio decodificado
    const source = audioCtx.createBufferSource(); // fonte de reprodução de uso único
    source.buffer = buffer; // conteúdo do arquivo
    source.connect(audioCtx.destination); // envia para a saída de áudio
    source.start(0); // toca imediatamente
  } catch {
    flashScreen(fallbackColor); // reserva visual quando o arquivo não pode ser tocado
  }
}

// Dispara o sinal de um marco. Retorna true quando algum sinal foi acionado, false quando o tipo é desconhecido.
export function triggerSignal(signal) {
  if (!signal || !SIGNAL_TYPES.includes(signal.type)) return false; // sinal ausente ou de tipo não suportado

  if (signal.type === 'luminoso') {
    return flashScreen(signal.color ?? DEFAULT_COLOR); // alerta visual na cor escolhida no sinal
  }

  // A partir daqui o sinal é do tipo som; sem áudio liberado, o alerta visual substitui o som.
  if (!audioReady()) return flashScreen(DEFAULT_COLOR);

  const source = String(signal.source ?? ''); // fonte sonora, tratada como texto mesmo quando ausente

  if (source.startsWith(PRESET_PREFIX)) {
    const name = source.slice(PRESET_PREFIX.length); // nome do predefinido após o prefixo
    const pattern = PRESET_PATTERNS[name];
    if (!pattern || !SOUND_PRESETS.includes(name)) return flashScreen(DEFAULT_COLOR); // predefinido desconhecido: alerta visual
    try {
      pattern(); // agenda as notas do predefinido
      return true;
    } catch {
      return flashScreen(DEFAULT_COLOR); // falha na síntese: alerta visual
    }
  }

  if (source.startsWith(UPLOAD_PREFIX)) {
    playUpload(source.slice(UPLOAD_PREFIX.length), DEFAULT_COLOR); // reprodução assíncrona do arquivo enviado
    return true; // a tentativa foi iniciada; a falha, se houver, cai no alerta visual dentro de playUpload
  }

  return flashScreen(DEFAULT_COLOR); // fonte sem formato reconhecido: alerta visual
}

// Remove do cache o áudio decodificado de um upload. Deve ser chamada quando o arquivo for excluído ou substituído.
export function forgetUpload(id) {
  uploadBuffers.delete(id); // a próxima reprodução, se houver, tentará carregar de novo
}
