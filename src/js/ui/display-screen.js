import { objectUrlFor } from '../services/media-store.js';
import { STATUS } from '../services/timer-engine.js';
import { createProgressView } from './progress-view.js';

const MESSAGE_MS = 8000; // tempo de permanência de uma mensagem de marco na tela

// Texto exibido para um marco. Mensagem vazia resulta em texto vazio: nada é mostrado, como o operador configurou.
export function messageFor(item) {
  return typeof item?.message === 'string' ? item.message.trim() : ''; // espaços nas pontas não aparecem na tela
}

// Cria um elemento com classe e texto opcionais.
function el(tag, className = '', text = '') {
  const node = document.createElement(tag); // elemento HTML solicitado
  if (className) node.className = className; // aplica a classe só quando informada
  if (text) node.textContent = text; // texto puro, sem interpretar HTML
  return node;
}

// Tela de exibição: cabeçalho com logos e título, progresso, controles e mensagens. O rodapé é global, fora desta tela.
export function createDisplayScreen({ container, onStart, onPause, onFinish }) {
  const root = el('section', 'display'); // raiz da tela projetada

  const header = el('header', 'display-header'); // cabeçalho: logo do departamento, título e logo da instituição
  const departmentSlot = el('div', 'logo logo-left'); // área do logo do departamento, à esquerda
  const departmentImg = el('img'); // imagem do logo do departamento
  departmentImg.alt = 'Logo do departamento'; // texto alternativo para leitores de tela
  departmentImg.hidden = true; // oculta até haver um logo carregado
  departmentSlot.append(departmentImg);

  const title = el('h1', 'display-title'); // título do evento, centralizado entre os logos

  const institutionSlot = el('div', 'logo logo-right'); // área do logo da instituição, à direita
  const institutionImg = el('img'); // imagem do logo da instituição
  institutionImg.alt = 'Logo da instituição'; // texto alternativo
  institutionImg.hidden = true; // oculta até haver um logo carregado
  institutionSlot.append(institutionImg);

  header.append(departmentSlot, title, institutionSlot); // ordem visual: departamento, título, instituição

  const progressHost = el('div', 'display-progress'); // local onde a visualização de progresso é montada

  const controls = el('div', 'display-controls'); // botões logo abaixo da barra
  const startBtn = el('button', '', 'Iniciar'); // inicia ou retoma o evento
  startBtn.type = 'button'; // evita comportamento de envio de formulário
  startBtn.addEventListener('click', () => onStart()); // delega ao chamador, que controla o motor
  const pauseBtn = el('button', '', 'Pausar'); // pausa a contagem
  pauseBtn.type = 'button';
  pauseBtn.addEventListener('click', () => onPause());
  const finishBtn = el('button', '', 'Finalizar'); // encerra o evento antes do término
  finishBtn.type = 'button';
  finishBtn.addEventListener('click', () => onFinish());
  controls.append(startBtn, pauseBtn, finishBtn); // ordem: Iniciar, Pausar, Finalizar

  const message = el('p', 'display-message'); // área de mensagens dos marcos
  message.setAttribute('role', 'status'); // leitores de tela anunciam a mudança
  message.setAttribute('aria-live', 'polite'); // anúncio sem interromper a leitura atual

  root.append(header, progressHost, controls, message); // ordem visual de cima para baixo
  container.replaceChildren(root); // substitui qualquer conteúdo anterior

  const progress = createProgressView({ container: progressHost }); // visualização de progresso dentro da tela
  const logoUrls = { department: null, institution: null }; // URLs temporárias ativas, para liberar depois
  let brandingToken = 0; // identifica a carga mais recente de logos
  let messageTimer = null; // temporizador que limpa a mensagem

  // Libera a URL temporária de um logo para não vazar memória ao trocar de evento.
  function releaseLogo(slot) {
    if (logoUrls[slot]) {
      URL.revokeObjectURL(logoUrls[slot]); // libera o objeto de URL
      logoUrls[slot] = null; // marca que não há URL ativa neste slot
    }
  }

  // Carrega um logo do armazenamento de mídia e exibe na área correspondente.
  async function setLogo(slot, img, id, token) {
    releaseLogo(slot); // libera a imagem anterior antes de carregar a nova
    if (!id) {
      img.hidden = true; // sem referência, a área fica oculta
      img.removeAttribute('src'); // limpa a imagem anterior
      return;
    }
    const url = await objectUrlFor(id).catch(() => null); // falha de leitura vira ausência de logo
    if (token !== brandingToken) {
      if (url) URL.revokeObjectURL(url); // resposta de um evento já substituído é descartada
      return;
    }
    if (!url) {
      img.hidden = true; // mídia não encontrada: a área fica oculta
      return;
    }
    logoUrls[slot] = url; // guarda a URL para liberar depois
    img.src = url; // exibe a imagem
    img.hidden = false; // torna a área visível
  }

  // Aplica os logos do evento. Cada chamada invalida as cargas anteriores ainda pendentes.
  function applyBranding(event) {
    const token = ++brandingToken; // nova carga; respostas antigas passam a ser descartadas
    const { departmentLogoId = null, institutionLogoId = null } = event.branding ?? {}; // referências do evento
    setLogo('department', departmentImg, departmentLogoId, token); // logo do departamento, à esquerda
    setLogo('institution', institutionImg, institutionLogoId, token); // logo da instituição, à direita
  }

  // Habilita apenas os botões que fazem sentido no estado atual.
  function setButtons(status) {
    startBtn.disabled = !(status === STATUS.IDLE || status === STATUS.PAUSED); // Iniciar no começo e para retomar após pausa
    pauseBtn.disabled = status !== STATUS.RUNNING; // Pausar só durante a execução
    finishBtn.disabled = !(status === STATUS.RUNNING || status === STATUS.PAUSED); // Finalizar em execução ou pausa
  }

  // Remove a mensagem visível e cancela o temporizador que a limparia.
  function clearMessage() {
    clearTimeout(messageTimer); // impede que um temporizador antigo apague uma mensagem nova
    message.textContent = ''; // esvazia a área
    message.style.color = ''; // volta à cor do tema
  }

  // Monta a tela para um evento: título, logos, barras e botões no estado inicial.
  function show(event) {
    title.textContent = event.title; // título do evento entre os logos
    progress.setEvent(event); // monta a visualização de progresso
    applyBranding(event); // carrega os logos do evento
    progress.setStatus(STATUS.IDLE); // sem classes de execução antes de iniciar
    setButtons(STATUS.IDLE); // apenas Iniciar fica disponível
    clearMessage();
  }

  // Repassa o estado do motor para a visualização e para os botões.
  function setStatus(status) {
    progress.setStatus(status); // classes de cor e pausa
    setButtons(status); // habilitação dos botões
  }

  // Atualiza a contagem, as barras e os horários a cada verificação do motor.
  function update(snapshot) {
    progress.update(snapshot);
  }

  // Exibe a mensagem de um marco na cor da letra escolhida. Texto vazio limpa a área, sem mostrar nada.
  function showMessage(text, color = null, ms = MESSAGE_MS) {
    clearTimeout(messageTimer); // cancela a limpeza de uma mensagem anterior
    if (!text) {
      clearMessage(); // mensagem vazia: a área fica limpa
      return;
    }
    message.textContent = text; // exibe o texto do marco
    message.style.color = color ?? ''; // cor escolhida no editor; ausente usa a cor do tema
    messageTimer = setTimeout(() => {
      clearMessage(); // apaga a mensagem após o tempo
    }, ms);
  }

  // Reajusta os tamanhos quando a aba do display volta a ficar visível.
  function refit() {
    progress.refit();
  }

  // Libera recursos ao sair da tela: URLs de logos, mensagens e o conteúdo da tela.
  function clear() {
    brandingToken += 1; // invalida cargas de logos pendentes
    clearMessage();
    title.textContent = ''; // remove o título da tela anterior
    releaseLogo('department');
    releaseLogo('institution');
    container.replaceChildren(); // remove a tela do DOM
  }

  return { show, update, setStatus, showMessage, refit, clear };
}
