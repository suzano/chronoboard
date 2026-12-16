import { createEventEditor } from './ui/event-editor.js';
import { createDisplayScreen, messageFor } from './ui/display-screen.js';
import { createAboutPanel, createFooterNode } from './ui/about.js';
import { createTimerEngine, STATUS } from './services/timer-engine.js';
import { triggerSignal, unlockAudio } from './services/alerts.js';
import { loadEvents, readAllRaw, saveEvents } from './services/storage.js';
import { downloadConfig, parseConfig, restoreMedia } from './io/config-io.js';
import { migrateAll, MIGRATION_STATUS } from './models/migration.js';
import { normalizeEvent } from './models/event.js';
import { validateEvent } from './models/validation.js';

const PENDING_KEY = 'chronoboard:events:v1-pendentes'; // chave que guarda registros aguardando revisão manual, sem apagar nada

const app = document.getElementById('app'); // ponto de montagem definido em index.html

// Estrutura fixa da página: cabeçalho com abas e ações de backup, aviso de estado, os três painéis e o rodapé global.
app.innerHTML = `
  <header class="topbar">
    <h1>ChronoBoard</h1>
    <nav class="tabs" role="tablist">
      <button type="button" role="tab" id="tab-editor" aria-selected="true" aria-controls="view-editor">Eventos</button>
      <button type="button" role="tab" id="tab-display" aria-selected="false" aria-controls="view-display" disabled>Exibição</button>
      <button type="button" role="tab" id="tab-about" aria-selected="false" aria-controls="view-about">Sobre</button>
    </nav>
    <div class="io">
      <button type="button" id="btn-export">Exportar backup</button>
      <label class="file-button">Importar<input type="file" id="file-import" accept="application/json,.json"></label>
    </div>
  </header>
  <p id="notice" class="notice" role="status" aria-live="polite"></p>
  <main>
    <div id="view-editor" role="tabpanel" aria-labelledby="tab-editor"></div>
    <div id="view-display" role="tabpanel" aria-labelledby="tab-display" hidden></div>
    <div id="view-about" role="tabpanel" aria-labelledby="tab-about" hidden></div>
  </main>
  <div id="footer-host"></div>
`;

const $ = (id) => document.getElementById(id); // atalho para buscar elementos por id
const tabEditor = $('tab-editor'); // aba de edição de eventos
const tabDisplay = $('tab-display'); // aba da tela projetada
const tabAbout = $('tab-about'); // aba com a seção Sobre
const viewEditor = $('view-editor'); // painel do editor
const viewDisplay = $('view-display'); // painel da exibição
const viewAbout = $('view-about'); // painel da seção Sobre
const notice = $('notice'); // área de mensagens rápidas

let events = loadEvents(); // eventos válidos da estrutura atual, já com duração normalizada
let engine = null; // motor de tempo do evento ativo; null quando não há evento na exibição
let activeEvent = null; // evento que está sendo exibido

// Rodapé global: montado uma única vez, abaixo da área principal, visível em todas as abas.
$('footer-host').replaceChildren(createFooterNode());

// Mostra uma mensagem por um tempo e depois a apaga.
function notify(text, ms = 4000) {
  notice.textContent = text; // exibe o texto
  clearTimeout(notify.timer); // cancela a limpeza de uma mensagem anterior
  notify.timer = setTimeout(() => {
    notice.textContent = ''; // apaga a mensagem após o tempo
  }, ms);
}

// Mostra apenas a aba escolhida e marca o botão correspondente como ativo.
function switchTab(target) {
  const tabs = { editor: tabEditor, display: tabDisplay, about: tabAbout }; // botão de cada aba
  const views = { editor: viewEditor, display: viewDisplay, about: viewAbout }; // painel de cada aba
  for (const key of Object.keys(tabs)) {
    const active = key === target; // verdadeiro apenas para a aba escolhida
    tabs[key].setAttribute('aria-selected', String(active)); // marca a aba ativa para leitores de tela
    views[key].hidden = !active; // mostra só o painel ativo
  }
  if (target === 'display') display.refit(); // reajusta a contagem, que depende da largura visível
}

// Tela de exibição, com as ações ligadas ao motor de tempo.
const display = createDisplayScreen({
  container: viewDisplay,
  onStart: () => toggleStart(), // Iniciar e Retomar usam a mesma ação
  onPause: () => engine?.pause(), // pausa o motor, se houver evento ativo
  onFinish: () => engine?.finish(), // encerra o evento manualmente
});

// Cria um motor novo para o evento e liga suas notificações à tela e aos sinais.
function createEngineFor(event) {
  return createTimerEngine({
    event,
    onFire: (item) => {
      if (item.signal) triggerSignal(item.signal); // só avisos têm sinal; marcos de bloco apenas exibem mensagem
      display.showMessage(messageFor(item), item.textColor); // mensagem na cor da letra escolhida para o marco
    },
    onTick: (snapshot) => display.update(snapshot), // atualiza barras, contagem e horários
    onStatus: (status) => display.setStatus(status), // reflete o estado nos botões e nas classes
  });
}

// Inicia ou retoma o evento ativo. Desbloqueia o áudio dentro do próprio clique, exigido pelos navegadores.
function toggleStart() {
  if (!engine) return; // sem evento ativo não há o que iniciar
  unlockAudio(); // o navegador só permite tocar som após um gesto do usuário
  engine.start(); // a primeira chamada registra o Início; as seguintes retomam após pausa
}

// Abre um evento na tela de exibição com um motor novo, descartando o anterior.
function openForDisplay(event) {
  engine?.destroy(); // libera o agendamento do motor anterior
  activeEvent = event;
  engine = createEngineFor(event); // motor novo, ainda parado
  display.show(event); // monta a tela para o evento
  tabDisplay.disabled = false; // libera a aba de exibição
  switchTab('display');
}

// Editor de eventos com as operações de salvar, excluir e iniciar.
const editor = createEventEditor({
  container: viewEditor,
  getEvents: () => events, // a lista atual é sempre lida do estado do main.js
  onSave: (event) => {
    const index = events.findIndex((item) => item.id === event.id); // procura o evento pelo id
    if (index === -1) events.push(event); // novo evento vai para o fim da lista
    else events[index] = event; // evento existente é substituído pela versão editada

    if (!saveEvents(events)) {
      notify('Não foi possível salvar no navegador. Exporte um backup.', 6000); // falha de armazenamento
      return;
    }
    notify('Evento salvo.');
    editor.refresh(); // redesenha a lista com o evento atualizado
  },
  onDelete: (id) => {
    events = events.filter((item) => item.id !== id); // remove da lista em memória
    if (!saveEvents(events)) {
      notify('Não foi possível atualizar o armazenamento.', 6000);
      return;
    }
    if (activeEvent?.id === id) { // se o evento excluído estava na exibição, a tela é fechada
      engine?.destroy();
      engine = null;
      activeEvent = null;
      display.clear();
      tabDisplay.disabled = true;
      switchTab('editor');
    }
  },
  onStart: openForDisplay, // o botão Iniciar da lista abre o evento na exibição
});

// Seção Sobre: montada uma única vez, pois não depende de dados do evento.
viewAbout.replaceChildren(createAboutPanel());

tabEditor.addEventListener('click', () => switchTab('editor'));
tabDisplay.addEventListener('click', () => switchTab('display'));
tabAbout.addEventListener('click', () => switchTab('about'));

$('btn-export').addEventListener('click', async () => {
  if (events.length === 0) {
    notify('Nenhum evento para exportar.');
    return;
  }
  try {
    await downloadConfig(events); // aguarda a leitura das mídias antes de gerar o arquivo
    notify('Backup exportado.');
  } catch (error) {
    notify(`Falha ao exportar o backup: ${error.message}`, 8000); // erro de leitura das mídias não é silencioso
  }
});

$('file-import').addEventListener('change', async (e) => {
  const file = e.target.files?.[0]; // arquivo escolhido pelo operador
  e.target.value = ''; // libera a seleção para importar o mesmo arquivo de novo
  if (!file) return;

  const result = parseConfig(await file.text()); // lê e valida sem gravar nada
  if (!result.ok) {
    notify(result.error, 6000); // arquivo recusado: nada é alterado
    return;
  }

  try {
    await restoreMedia(result.media); // primeiro as mídias, para que nenhum evento aponte para algo inexistente
  } catch (error) {
    notify(`Não foi possível restaurar as mídias do backup: ${error.message}`, 8000);
    return; // interrompe antes de gravar os eventos
  }

  events = result.events; // eventos importados substituem a lista atual
  if (!saveEvents(events)) {
    notify('Não foi possível salvar as configurações importadas.', 6000);
    return;
  }
  editor.refresh();

  const suffix = result.rejected > 0 ? ` ${result.rejected} evento(s) recusado(s).` : ''; // contagem dos recusados
  const reasons = result.reasons.length > 0 ? ` Motivo: ${result.reasons[0]}` : ''; // primeiro motivo, para orientar a correção
  notify(`${events.length} evento(s) importado(s).${suffix}${reasons}`, 8000);
});

// Atalho de teclado: barra de espaço alterna Iniciar e Pausar quando a tela de exibição está visível.
window.addEventListener('keydown', (e) => {
  if (!engine || viewDisplay.hidden) return; // só atua com evento ativo na exibição
  const tag = e.target?.tagName; // elemento que tem o foco
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return; // não interfere na digitação nem em botões focados
  if (e.code !== 'Space') return; // outras teclas não têm ação
  e.preventDefault(); // evita a rolagem da página ao pressionar espaço
  if (engine.status() === STATUS.RUNNING) engine.pause(); // em execução, pausa
  else toggleStart(); // parado ou pausado, inicia ou retoma
});

// Lê a lista de pendências atual; retorna lista vazia quando não há nada ou o conteúdo é ilegível.
function readPending() {
  try {
    const value = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return []; // conteúdo ilegível: a gravação abaixo só ocorre se houver uma lista válida para somar
  }
}

// Separa, na carga, os registros que não podem ficar na lista principal. Nada é apagado: pendências são acumuladas.
(function separateLegacy() {
  const raw = readAllRaw(); // registros brutos, sem filtro, para que nenhum seja perdido
  if (raw.length === 0) return; // armazenamento vazio: nada a separar

  const legacy = raw.filter((item) => typeof item?.durationSeconds !== 'number'); // sem duração numérica, é formato antigo
  const invalidCurrent = raw
    .filter((item) => typeof item?.durationSeconds === 'number')
    .map((item) => ({ item, normalized: normalizeEvent(item) }))
    .filter(({ normalized }) => validateEvent(normalized).length > 0)
    .map(({ item, normalized }) => ({
      status: MIGRATION_STATUS.INVALID,
      reasons: validateEvent(normalized), // motivo real da recusa, como "informe ao menos um bloco"
      original: item, // registro intacto, sem a normalização
    }));

  if (legacy.length === 0 && invalidCurrent.length === 0) return; // tudo já está atual e válido

  const summary = migrateAll(legacy); // separa convertidos, em revisão e inválidos do formato antigo
  const pending = [...summary.review, ...summary.invalid, ...invalidCurrent].map((r) => ({
    status: r.status,
    reasons: r.reasons,
    original: r.original,
  }));

  // Primeiro grava as pendências; só depois altera a lista principal. Se a primeira gravação falhar, nada é perdido.
  if (pending.length > 0) {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify([...readPending(), ...pending])); // soma às pendências anteriores
    } catch {
      notify('Não foi possível preservar eventos pendentes. Exporte um backup antes de continuar.', 8000);
      return; // mantém a lista principal intacta
    }
  }

  // A lista principal recebe os eventos já válidos (carregados em `events`) e as conversões exatas do formato antigo.
  events = [...events, ...summary.migrated.map((r) => r.event)];
  saveEvents(events); // grava a lista principal sem os registros pendentes

  const message = `${summary.migrated.length} evento(s) convertido(s).`
    + (pending.length > 0 ? ` ${pending.length} evento(s) aguardam revisão manual e foram preservados.` : '');
  notify(message, 8000);
})();

switchTab('editor'); // a página abre na aba de eventos
