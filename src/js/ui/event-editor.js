import { ANCHORS, createBlock, createEvent, createWarning, sumBlockDurations } from '../models/event.js';
import { validateEvent } from '../models/validation.js';
import { MEDIA_KINDS, saveMedia } from '../services/media-store.js';
import { colorPicker, durationInput, formatDuration, h, signalPicker } from './form-controls.js';

// Rótulos em português para a referência de cada aviso, exibidos no seletor "Mostrar a partir do".
const ANCHOR_LABELS = { start: 'Início do bloco', end: 'Término do bloco' };

// Converte o deslocamento guardado em segundos para minutos, que é a unidade mostrada ao operador.
function secondsToMinutes(seconds) {
  return Number.isFinite(seconds) ? seconds / 60 : ''; // valor ausente ou inválido aparece como campo vazio
}

// Converte minutos digitados em segundos inteiros, o formato guardado no evento.
function minutesToSeconds(value) {
  if (value === '' || value === null) return NaN; // campo vazio fica como NaN para a validação acusar
  return Math.round(Number(value) * 60); // arredonda para segundos inteiros, exigidos pela validação
}

// Campo de cor com rótulo acima da paleta. Com align 'right', o campo inteiro fica encostado à direita da linha.
function paletteField(label, value, onChange, align = 'left') {
  const alignClass = align === 'right' ? 'palette-field-right' : ''; // classe que empurra o campo para a direita
  return h(
    'div',
    { class: `palette-field ${alignClass}`.trim() }, // rótulo e paleta agrupados
    h('span', { class: 'hint', text: label }), // texto que explica a cor escolhida
    colorPicker({ label, value, onChange }), // amostras da paleta fixa
  );
}

// Campo de texto com rótulo visível acima do controle, sem texto interno de exemplo.
function labeledInput(label, props) {
  return h(
    'label',
    { class: 'field' }, // rótulo e campo empilhados, como os demais campos do formulário
    h('span', { class: 'hint', text: label }), // rótulo visível acima do campo
    h('input', { type: 'text', 'aria-label': label, ...props }), // campo de texto com o mesmo nome do rótulo
  );
}

// Campo de logo: mostra o estado atual, permite enviar uma imagem e remover a referência.
// O parâmetro align define a direção do conteúdo: 'left' para o cabeçalho esquerdo, 'right' para o direito.
function logoField({ label, value, onChange, onError, align = 'right' }) {
  const input = h('input', {
    type: 'file', // seletor de arquivo do navegador
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml', // formatos de imagem aprovados
    'aria-label': `Enviar ${label}`, // rótulo acessível que identifica o campo
    onchange: async (e) => {
      const file = e.target.files?.[0]; // arquivo escolhido pelo operador
      e.target.value = ''; // libera a seleção para escolher o mesmo arquivo em outra vez
      if (!file) return; // cancelamento não faz nada
      try {
        onChange(await saveMedia(file, MEDIA_KINDS.LOGO)); // grava e guarda o identificador devolvido
      } catch (error) {
        onError(error.message); // mostra o motivo da recusa, como tamanho ou formato
      }
    },
  });

  // Classe que define a direção do conteúdo: logo-field-left ou logo-field-right.
  const alignClass = align === 'left' ? 'logo-field-left' : 'logo-field-right';

  return h(
    'div',
    { class: `field logo-field ${alignClass}` }, // base comum mais a direção do alinhamento
    h('span', { text: label }), // rótulo do campo
    h('p', { class: 'hint', text: value ? 'Logo definido.' : 'Nenhum logo definido.' }), // estado atual
    h(
      'div',
      { class: 'row logo-actions' }, // botões seguem a direção definida pela classe do campo
      h('label', { class: 'file-button' }, h('span', { text: 'Enviar imagem' }), input), // botão de envio
      value ? h('button', { type: 'button', text: 'Remover logo', onclick: () => onChange(null) }) : null, // remove só a referência
    ),
  );
}

// Texto de orientação do deslocamento, em linhas separadas, conforme a indicação do cliente.
function offsetExample() {
  return h(
    'div',
    null, // sem classe: os parágrafos se empilham naturalmente
    h('p', { class: 'hint', text: 'Exemplo:' }),
    h('p', { class: 'hint', text: 'Início do bloco: 60 = 1 hora após o início' }),
    h('p', { class: 'hint', text: 'Término do bloco: -5 = 5 minutos antes do término' }),
    h('p', { class: 'hint', text: 'O aviso precisa caber dentro do próprio bloco.' }),
  );
}

// Editor de eventos: lista os eventos salvos e abre um rascunho para criar ou editar.
export function createEventEditor({ container, getEvents, onSave, onDelete, onStart }) {
  let draft = null; // rascunho em edição, independente do evento salvo
  let errors = []; // erros de validação mostrados ao operador
  let notice = ''; // mensagem de upload ou de armazenamento
  let totalNode = null; // elemento que mostra a duração total; atualizado sem redesenhar a tela

  // Recalcula a duração do evento como soma dos blocos e atualiza o total exibido.
  function syncDuration() {
    draft.durationSeconds = sumBlockDurations(draft); // a duração é derivada, nunca digitada
    if (totalNode) totalNode.textContent = formatDuration(draft.durationSeconds); // troca só o texto, sem redesenhar
  }

  // Redesenha a tela inteira a partir do estado atual.
  function render() {
    const nodes = [listPanel()]; // a lista de eventos está sempre visível
    if (draft) nodes.push(formPanel()); // o formulário aparece somente com um rascunho aberto
    container.replaceChildren(...nodes); // substitui o conteúdo de uma vez
  }

  // Abre um rascunho novo, que já nasce com um bloco, ou uma cópia do evento existente.
  function openDraft(event) {
    draft = event
      ? structuredClone(event) // cópia profunda: editar não altera o evento salvo antes de confirmar
      : createEvent({ title: '', blocks: [createBlock({ label: 'Bloco 1', durationSeconds: 600 })] }); // exigência mínima: um bloco
    errors = [];
    notice = '';
    render();
  }

  // Descarta o rascunho sem gravar nada.
  function closeDraft() {
    draft = null;
    errors = [];
    notice = '';
    totalNode = null;
    render();
  }

  // Exclui um evento após confirmação, fechando o rascunho se ele for o que está aberto.
  function removeEvent(event) {
    if (!globalThis.confirm('Excluir este evento?')) return; // exclusão exige confirmação explícita
    onDelete(event.id);
    if (draft?.id === event.id) closeDraft(); // evita manter aberto um rascunho de evento excluído
    else render();
  }

  // Mostra uma mensagem de erro de mídia dentro do formulário.
  function showError(message) {
    notice = message;
    render();
  }

  // Envia o arquivo de som ao armazenamento de mídia; o retorno é o identificador a ser referenciado.
  const uploadSound = (file) => saveMedia(file, MEDIA_KINDS.SOUND);

  // Painel com a lista de eventos salvos.
  function listPanel() {
    const events = getEvents(); // lista atual, vinda do main.js
    return h(
      'section',
      { class: 'panel' },
      h('h2', { text: 'Eventos' }),
      h('button', { type: 'button', text: 'Novo evento', onclick: () => openDraft(null) }),
      events.length === 0
        ? h('p', { text: 'Nenhum evento cadastrado.' })
        : h('ul', { class: 'event-list' }, ...events.map(eventItem)),
    );
  }

  // Linha de um evento com as ações de iniciar, editar e excluir.
  function eventItem(event) {
    return h(
      'li',
      null,
      h('span', { text: `${event.title} (${formatDuration(event.durationSeconds)})` }), // título e duração total derivada
      h('button', { type: 'button', text: 'Iniciar', onclick: () => onStart(event) }),
      h('button', { type: 'button', text: 'Editar', onclick: () => openDraft(event) }),
      h('button', { type: 'button', text: 'Excluir', onclick: () => removeEvent(event) }),
    );
  }

  // Formulário do evento: título, duração total calculada, logos na ordem do cabeçalho, blocos e erros de validação.
  function formPanel() {
    syncDuration(); // recalcula antes de desenhar, para o total exibido estar correto
    totalNode = h('strong', { text: formatDuration(draft.durationSeconds) }); // total em destaque
    return h(
      'form',
      { class: 'panel event-form', novalidate: true, onsubmit: onSubmit },
      h('h2', { text: 'Evento' }),
      h(
        'label',
        { class: 'field' },
        h('span', { text: 'Título' }),
        h('input', {
          type: 'text',
          value: draft.title,
          oninput: (e) => {
            draft.title = e.target.value; // o título é lido direto no rascunho
          },
        }),
      ),
      h('p', { class: 'hint' }, 'Duração total (soma dos blocos internos): ', totalNode),
      h(
        'div',
        { class: 'row' },
        logoField({
          label: 'Logo do departamento (cabeçalho esquerdo)',
          value: draft.branding.departmentLogoId,
          align: 'left', // cabeçalho esquerdo: conteúdo alinhado à esquerda
          onChange: (id) => {
            draft.branding.departmentLogoId = id; // guarda a referência ou remove com null
            render();
          },
          onError: showError,
        }),
        logoField({
          label: 'Logo da instituição (cabeçalho direito)',
          value: draft.branding.institutionLogoId,
          align: 'right', // cabeçalho direito: conteúdo alinhado à direita
          onChange: (id) => {
            draft.branding.institutionLogoId = id;
            render();
          },
          onError: showError,
        }),
      ),
      h(
        'fieldset',
        null,
        h('legend', { text: 'Blocos internos' }),
        h('p', {
          class: 'hint',
          text: 'Obrigatório, no mínimo um bloco. Os blocos são sequenciais, e a duração do evento é a soma deles.',
        }),
        ...draft.blocks.map(blockCard),
        h('button', { type: 'button', text: '+ Bloco', onclick: addBlock }),
      ),
      notice ? h('p', { class: 'notice', role: 'status', text: notice }) : null,
      errors.length > 0
        ? h('ul', { class: 'errors', role: 'alert' }, ...errors.map((msg) => h('li', { text: msg })))
        : null,
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'submit', text: 'Salvar' }),
        h('button', { type: 'button', text: 'Cancelar', onclick: closeDraft }),
      ),
    );
  }

  // Cartão de um bloco: rótulo, duração, mensagens de início e término com a cor da letra à direita, e avisos aninhados.
  // O bloco não tem sinal nem cor de barra: a barra usa a cor do tema, e apenas os avisos disparam sinal.
  function blockCard(block, index) {
    const n = index + 1; // número exibido ao operador
    return h(
      'div',
      { class: 'card' },
      h('h3', { text: `Bloco ${n}` }),
      h(
        'div',
        { class: 'row' },
        labeledInput('Rótulo', {
          value: block.label,
          oninput: (e) => {
            block.label = e.target.value; // rótulo lido direto no bloco
          },
        }),
      ),
      durationInput({
        label: `Duração do bloco ${n}`,
        seconds: block.durationSeconds,
        onChange: (seconds) => {
          block.durationSeconds = seconds; // NaN fica no bloco até a validação acusar
          syncDuration(); // atualiza o total do evento sem redesenhar a tela
        },
      }),
      h(
        'div',
        { class: 'row' },
        labeledInput('Mensagem ao iniciar', {
          value: block.messageStart,
          oninput: (e) => {
            block.messageStart = e.target.value; // mensagem de início lida direto no bloco
          },
        }),
        labeledInput('Mensagem ao terminar', {
          value: block.messageEnd,
          oninput: (e) => {
            block.messageEnd = e.target.value; // mensagem de término lida direto no bloco
          },
        }),
        paletteField(
          'Cor da letra das mensagens deste bloco',
          block.messageColor,
          (color) => {
            block.messageColor = color; // a mesma cor vale para as duas mensagens
            render(); // redesenha para refletir a amostra escolhida
          },
          'right', // alinhado à direita da linha
        ),
      ),
      h('p', { class: 'hint', text: 'Avisos deste bloco' }),
      ...block.warnings.map((warning, i) => warningCard(block, warning, i)), // avisos ficam dentro do bloco
      h(
        'div',
        { class: 'actions' },
        h('button', {
          type: 'button',
          text: '+ Aviso',
          onclick: () => {
            block.warnings.push(createWarning({ anchor: 'end', offsetSeconds: -60 })); // padrão: 1 minuto antes do término
            render();
          },
        }),
        h('button', {
          type: 'button',
          text: 'Remover bloco',
          disabled: draft.blocks.length <= 1, // não é possível remover o último bloco
          onclick: () => {
            draft.blocks = draft.blocks.filter((item) => item !== block); // remove pelo objeto, não pelo índice
            syncDuration(); // a duração do evento acompanha a remoção
            render();
          },
        }),
      ),
    );
  }

  // Cartão de um aviso. "Mostrar a partir do" define a referência; "Minutos" o deslocamento, em que negativo significa antes.
  // A cor da letra fica à direita da mensagem; abaixo, cor da barra à esquerda e tipo de sinal à direita.
  function warningCard(block, warning, index) {
    return h(
      'div',
      { class: 'card inner' },
      h('h4', { text: `Aviso ${index + 1}` }),
      h(
        'div',
        { class: 'row' },
        h(
          'label',
          { class: 'field offset-field' }, // rótulo visível acima do seletor de referência
          h('span', { class: 'hint', text: 'Mostrar a partir do' }),
          h(
            'select',
            {
              'aria-label': 'Mostrar a partir do',
              onchange: (e) => {
                warning.anchor = e.target.value; // a referência muda o cálculo do instante
                render();
              },
            },
            ...ANCHORS.map((anchor) =>
              h('option', { value: anchor, selected: anchor === warning.anchor, text: ANCHOR_LABELS[anchor] }),
            ),
          ),
        ),
        h(
          'label',
          { class: 'field offset-field' }, // rótulo visível acima do campo de minutos
          h('span', { class: 'hint', text: 'Minutos (negativo = antes)' }),
          h('input', {
            type: 'number',
            step: 'any', // aceita frações de minuto, que viram segundos inteiros na conversão
            placeholder: '-1',
            value: secondsToMinutes(warning.offsetSeconds),
            'aria-label': 'Minutos (negativo = antes)',
            oninput: (e) => {
              warning.offsetSeconds = minutesToSeconds(e.target.value); // minutos digitados viram segundos guardados
            },
          }),
        ),
        labeledInput('Mensagem do aviso', {
          value: warning.message,
          oninput: (e) => {
            warning.message = e.target.value; // mensagem lida direto no aviso
          },
        }),
        paletteField(
          'Cor da letra da mensagem do aviso',
          warning.textColor,
          (color) => {
            warning.textColor = color;
            render();
          },
          'right', // alinhado à direita da linha
        ),
      ),
      offsetExample(),
      h(
        'div',
        { class: 'split' }, // duas colunas na mesma linha, com o mesmo alinhamento dos logos
        h(
          'div',
          { class: 'split-left' }, // coluna da esquerda: cor da barra
          paletteField(
            'Cor do aviso na barra',
            warning.color,
            (color) => {
              warning.color = color;
              render();
            },
          ),
        ),
        h(
          'div',
          { class: 'split-right' }, // coluna da direita: tipo de sinal, alinhado à direita
          h('p', { class: 'hint', text: 'Tipo de sinal' }),
          signalPicker({
            label: 'Tipo de sinal do aviso',
            signal: warning.signal,
            onChange: (signal) => {
              warning.signal = signal;
              render();
            },
            onUploadSound: uploadSound,
            onError: showError,
          }),
        ),
      ),
      h('button', {
        type: 'button',
        text: 'Remover aviso',
        onclick: () => {
          block.warnings = block.warnings.filter((item) => item !== warning); // remove pelo objeto
          render();
        },
      }),
    );
  }

  // Adiciona um bloco ao fim da sequência e atualiza a duração total.
  function addBlock() {
    draft.blocks.push(createBlock({ label: `Bloco ${draft.blocks.length + 1}`, durationSeconds: 600 })); // padrão: 10 minutos
    syncDuration(); // a duração do evento cresce com o novo bloco
    render();
  }

  // Valida o rascunho com as mesmas regras do armazenamento; só salva quando não há erros.
  function onSubmit(e) {
    e.preventDefault(); // impede o envio nativo, que recarregaria a página
    syncDuration(); // garante que a duração salva é a soma atual dos blocos
    errors = validateEvent(draft); // mesma validação usada na importação e no armazenamento
    if (errors.length > 0) {
      render(); // mantém o rascunho aberto para correção
      return;
    }
    onSave(draft); // entrega o evento validado ao chamador, que persiste
    closeDraft();
  }

  render(); // desenho inicial da tela

  return { refresh: render }; // permite ao chamador redesenhar após alterações externas
}
