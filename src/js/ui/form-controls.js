import { PALETTE, SIGNAL_TYPES, SOUND_PRESETS } from '../models/event.js';

// Nomes em português para os tipos de sinal exibidos nos seletores.
export const SIGNAL_LABELS = Object.freeze({ luminoso: 'Sinal luminoso', som: 'Som' });

// Nomes em português para os sons predefinidos, sintetizados pelo Web Audio.
export const SOUND_LABELS = Object.freeze({ chime: 'Carrilhão', alarm: 'Alarme', bell: 'Sino' });

// Nomes das cores da paleta, usados como rótulo acessível de cada amostra.
export const COLOR_NAMES = Object.freeze({
  '#facc15': 'amarelo',
  '#ef4444': 'vermelho',
  '#22c55e': 'verde',
  '#3b82f6': 'azul',
  '#a855f7': 'roxo',
  '#f97316': 'laranja',
  '#06b6d4': 'ciano',
  '#ffffff': 'branco',
});

// Cria um elemento HTML com atributos e filhos, tratando propriedades especiais do DOM.
export function h(tag, props, ...children) {
  const node = document.createElement(tag); // cria o elemento solicitado
  for (const [key, value] of Object.entries(props ?? {})) { // percorre os atributos pedidos
    if (value === undefined || value === null || value === false) continue; // valor ausente ou falso não é gravado
    if (key === 'class') node.className = value; // classe CSS
    else if (key === 'text') node.textContent = value; // texto puro, sem interpretar HTML
    else if (key === 'value') node.value = value; // valor de campo, definido como propriedade
    else if (key === 'checked' || key === 'selected' || key === 'disabled') node[key] = Boolean(value); // propriedades booleanas do DOM
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value); // onclick vira listener de click
    else node.setAttribute(key, value === true ? '' : value); // demais atributos HTML comuns
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false)); // anexa só filhos válidos
  return node;
}

// Separa segundos totais em horas, minutos e segundos para preencher os três campos.
export function splitDuration(totalSeconds) {
  const safe = Number.isFinite(totalSeconds) && totalSeconds >= 0 ? Math.floor(totalSeconds) : 0; // valor inválido vira zero
  return {
    hours: Math.floor(safe / 3600), // horas inteiras
    minutes: Math.floor((safe % 3600) / 60), // minutos restantes após as horas
    seconds: safe % 60, // segundos restantes após os minutos
  };
}

// Junta os três campos em segundos totais; campo vazio, negativo ou fracionário resulta em NaN para a validação barrar.
export function joinDuration({ hours, minutes, seconds }) {
  const parts = [hours, minutes, seconds].map((n) => (n === '' || n === null ? NaN : Number(n))); // vazio vira NaN, não zero
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return NaN; // qualquer campo inválido invalida o total
  return parts[0] * 3600 + parts[1] * 60 + parts[2]; // soma em segundos
}

// Formata segundos como HH:MM:SS para exibição nas listas.
export function formatDuration(totalSeconds) {
  const { hours, minutes, seconds } = splitDuration(totalSeconds); // reaproveita a separação
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':'); // dois dígitos em cada parte
}

// Seletor de duração com três campos numéricos; devolve o total em segundos a cada alteração.
export function durationInput({ label, seconds, onChange }) {
  const current = splitDuration(seconds); // estado local dos três campos
  const emit = () => onChange(joinDuration(current)); // informa o total sempre que algum campo muda

  // Cria um campo numérico ligado a uma das partes da duração.
  const field = (key, max, unit) =>
    h('input', {
      type: 'number',
      min: 0,
      max,
      step: 1,
      value: String(current[key]), // valor inicial do campo
      'aria-label': `${label}: ${unit}`, // rótulo acessível que identifica a parte
      oninput: (e) => {
        current[key] = e.target.value === '' ? '' : Number(e.target.value); // campo vazio é guardado como texto vazio
        emit(); // propaga o novo total
      },
    });

  return h(
    'fieldset',
    { class: 'duration' },
    h('legend', { text: label }),
    h(
      'div',
      { class: 'row' },
      field('hours', 24, 'horas'),
      field('minutes', 59, 'minutos'),
      field('seconds', 59, 'segundos'),
    ),
  );
}

// Paleta de cores em forma de amostras; cada amostra é um botão com papel de opção de rádio.
export function colorPicker({ label, value, onChange }) {
  return h(
    'div',
    { class: 'palette', role: 'radiogroup', 'aria-label': label }, // agrupa as amostras como uma escolha única
    ...PALETTE.map((color) =>
      h('button', {
        type: 'button', // não envia formulário ao clicar
        class: 'swatch',
        role: 'radio',
        'aria-checked': String(color === value), // marca a cor atualmente escolhida
        'aria-label': COLOR_NAMES[color] ?? color, // nome da cor para leitores de tela
        title: COLOR_NAMES[color] ?? color, // dica visual ao passar o mouse
        style: `background:${color}`, // a amostra mostra a própria cor
        onclick: () => onChange(color), // devolve a cor escolhida
      }),
    ),
  );
}

// Seletor de som: predefinidos sintetizados, ou um arquivo .mp3 enviado e gravado no IndexedDB.
function soundPicker({ label, signal, onChange, onUploadSound, onError }) {
  const source = String(signal.source ?? ''); // fonte atual, tratada como texto mesmo quando ausente
  const isUpload = source.startsWith('upload:'); // indica se o som atual é um arquivo enviado

  const select = h(
    'select',
    {
      'aria-label': `${label}: som`,
      onchange: (e) => onChange({ ...signal, source: e.target.value }), // troca para o predefinido escolhido
    },
    ...SOUND_PRESETS.map((name) =>
      h('option', {
        value: `preset:${name}`,
        selected: source === `preset:${name}`, // marca o predefinido atual
        text: SOUND_LABELS[name],
      }),
    ),
    isUpload ? h('option', { value: source, selected: true, text: 'Arquivo .mp3 enviado' }) : null, // opção extra só quando há upload
  );

  const upload = h('input', {
    type: 'file',
    accept: '.mp3,audio/mpeg', // limita a seleção ao formato aprovado
    'aria-label': `${label}: enviar arquivo .mp3`,
    onchange: async (e) => {
      const file = e.target.files?.[0]; // primeiro arquivo selecionado
      e.target.value = ''; // limpa o campo para permitir selecionar o mesmo arquivo de novo
      if (!file) return; // cancelamento da janela não faz nada
      try {
        const id = await onUploadSound(file); // grava o arquivo e recebe o identificador
        onChange({ ...signal, source: `upload:${id}` }); // o sinal passa a referenciar o arquivo gravado
      } catch (error) {
        onError(error.message); // mostra o motivo, como tamanho acima do limite ou formato incorreto
      }
    },
  });

  return h(
    'div',
    { class: 'row' },
    select,
    h('label', { class: 'file-button' }, h('span', { text: 'Enviar .mp3' }), upload), // rótulo estilizado como botão
  );
}

// Seletor de sinal completo: tipo, e em seguida cor (luminoso) ou som (som). Cada alteração devolve um sinal novo.
export function signalPicker({ label, signal, onChange, onUploadSound, onError }) {
  const typeSelect = h(
    'select',
    {
      'aria-label': `${label}: tipo`,
      onchange: (e) => onChange({ ...signal, type: e.target.value }), // mantém cor e fonte; só o tipo muda
    },
    ...SIGNAL_TYPES.map((type) =>
      h('option', { value: type, selected: type === signal.type, text: SIGNAL_LABELS[type] }),
    ),
  );

  const body =
    signal.type === 'luminoso'
      ? colorPicker({
          label: `${label}: cor do sinal luminoso`,
          value: signal.color,
          onChange: (color) => onChange({ ...signal, color }), // troca só a cor, mantendo o tipo
        })
      : soundPicker({ label, signal, onChange, onUploadSound, onError }); // sinal de som usa o seletor de som

  return h('div', { class: 'signal' }, typeSelect, body);
}
