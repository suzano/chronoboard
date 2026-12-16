import { layoutBlocks, resolveWarningSeconds } from '../models/event.js';
import { STATUS } from '../services/timer-engine.js';

// Preenche um número com zero à esquerda até ter dois dígitos.
const pad = (n) => String(n).padStart(2, '0');

// Limita um valor ao intervalo [min, max].
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Formata segundos restantes como HH:MM:SS, com largura fixa para que a contagem não mude de tamanho.
export function formatRemaining(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds)); // segundos inteiros, nunca negativos; arredonda para cima para chegar a zero só no término
  const h = Math.floor(s / 3600); // horas inteiras restantes
  const m = Math.floor((s % 3600) / 60); // minutos restantes após as horas
  const sec = s % 60; // segundos restantes após os minutos
  return [h, m, sec].map(pad).join(':'); // monta o texto no formato fixo HH:MM:SS
}

// Formata um Date como HH:MM no fuso local; valor ausente aparece como traço.
export function formatClock(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '--:--'; // antes do Iniciar não há horário registrado
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`; // horas e minutos com dois dígitos
}

// Cria um elemento com classe e texto opcionais.
function el(tag, className = '', text = '') {
  const node = document.createElement(tag); // elemento HTML solicitado
  if (className) node.className = className; // aplica a classe só quando informada
  if (text) node.textContent = text; // texto puro, sem interpretar HTML
  return node;
}

// Visualização do progresso: nome e contagem do bloco em execução, barra principal, blocos pendentes e barra fina do evento.
export function createProgressView({ container }) {
  const root = el('div', 'progress'); // raiz que recebe as classes de estado (running, paused, finished)

  const titleRow = el('div', 'clock-row'); // agrupa o nome do bloco e a contagem, ocupando a largura da barra principal
  const blockTitle = el('p', 'block-title', 'Bloco'); // nome do bloco em execução, com a mesma fonte do título do evento
  const clockValue = el('span', 'clock-value', '00:00:00'); // contagem do bloco em execução, ampliada pelo script
  titleRow.append(blockTitle, clockValue); // o nome fica acima da contagem

  const track = el('div', 'progress-track'); // barra principal, acompanha o bloco em execução
  track.setAttribute('role', 'progressbar'); // leitores de tela reconhecem a barra
  track.setAttribute('aria-label', 'Progresso do bloco em execução');
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');
  const fill = el('div', 'progress-fill'); // preenchimento da barra principal
  track.append(fill);

  const blocksHost = el('div', 'blocks'); // uma barra por bloco ainda não iniciado, uma abaixo da outra

  const eventTrack = el('div', 'progress-track progress-track-thin'); // barra fina do evento inteiro
  eventTrack.setAttribute('role', 'progressbar');
  eventTrack.setAttribute('aria-label', 'Tempo total do evento');
  eventTrack.setAttribute('aria-valuemin', '0');
  eventTrack.setAttribute('aria-valuemax', '100');
  eventTrack.setAttribute('aria-valuenow', '0');
  const eventFill = el('div', 'progress-fill'); // preenchimento da barra fina
  eventTrack.append(eventFill);

  const labels = el('div', 'progress-labels'); // horários de início e término, abaixo da barra fina
  const startLabel = el('span', '', 'Início --:--'); // horário registrado no clique em Iniciar
  const endLabel = el('span', '', 'Término --:--'); // término previsto ou real
  labels.append(startLabel, endLabel);

  root.append(titleRow, track, blocksHost, eventTrack, labels); // ordem visual de cima para baixo
  container.replaceChildren(root); // substitui qualquer conteúdo anterior

  const blockNodes = new Map(); // id do bloco -> { row, fill, marks } para atualizar cada barra

  // Ajusta a contagem para ocupar metade da largura da janela, sem passar de um quarto da altura, para não empurrar o restante da tela para fora.
  function fitCountdown() {
    if (!root.isConnected) return; // sem a tela montada na página não há medida válida
    clockValue.style.fontSize = ''; // volta ao tamanho do CSS antes de medir

    const viewportWidth = globalThis.innerWidth || 0; // largura da janela, referência do tamanho pedido
    const viewportHeight = globalThis.innerHeight || 0; // altura da janela, usada como teto para não exceder a tela
    const valueWidth = clockValue.getBoundingClientRect().width; // largura atual da contagem
    const valueSize = parseFloat(getComputedStyle(clockValue).fontSize); // tamanho atual da contagem, em pixels
    if (!viewportWidth || !valueWidth || !valueSize) return; // medida zerada (aba oculta) não ajusta nada

    // A largura do texto cresce linearmente com o tamanho da fonte, então a proporção dá o tamanho que ocupa metade da tela.
    const sizeByWidth = (valueSize * (viewportWidth * 0.5)) / valueWidth;
    const sizeByHeight = viewportHeight * 0.25; // teto pela altura: a contagem não ocupa mais de um quarto da janela
    const size = viewportHeight ? Math.min(sizeByWidth, sizeByHeight) : sizeByWidth; // menor valor entre os dois limites
    clockValue.style.fontSize = `${size}px`; // aplica o tamanho final da contagem
  }

  // Monta a tela para o evento: nome e contagem inicial pelo primeiro bloco, barras dos blocos e marcas dos avisos.
  function setEvent(event) {
    const firstBlock = event.blocks[0] ?? null; // primeiro bloco é o que entra em execução ao iniciar
    blockTitle.textContent = firstBlock?.label || 'Bloco'; // nome inicial é o do primeiro bloco
    clockValue.textContent = formatRemaining(firstBlock?.durationSeconds ?? event.durationSeconds); // contagem inicial do primeiro bloco
    startLabel.textContent = 'Início --:--'; // ainda não há início registrado
    endLabel.textContent = 'Término --:--'; // ainda não há término calculado
    fill.style.width = '0%'; // barra principal começa vazia
    eventFill.style.width = '0%'; // barra fina começa vazia
    track.setAttribute('aria-valuenow', '0');
    eventTrack.setAttribute('aria-valuenow', '0');

    blocksHost.replaceChildren(); // descarta as barras do evento anterior
    blockNodes.clear(); // remove as referências antigas

    for (const { block, startSeconds, endSeconds } of layoutBlocks(event)) {
      const span = endSeconds - startSeconds; // duração do bloco, usada para posicionar os avisos
      const row = el('div', 'block-row'); // linha do bloco, oculta quando o bloco começa
      const name = el('span', 'block-name', block.label || 'Bloco'); // rótulo do bloco na lista de pendentes
      const bar = el('div', 'block-track'); // trilho da barra do bloco
      const blockFill = el('div', 'block-fill'); // preenchimento do bloco, com a cor do tema definida no CSS
      blockFill.style.width = '0%'; // o bloco começa vazio
      bar.append(blockFill);

      // Cada aviso vira uma marca posicionada pela fração do bloco em que ocorre.
      const marks = block.warnings.map((warning) => {
        const fraction = clamp(resolveWarningSeconds(block, warning) / span, 0, 1); // posição entre 0 e 1
        const mark = el('span', 'progress-mark'); // marca visual do aviso
        mark.style.left = `${fraction * 100}%`; // posiciona a marca na barra
        mark.style.background = warning.color; // cor escolhida no aviso
        mark.title = warning.message || ''; // mensagem aparece como dica ao passar o mouse
        bar.append(mark);
        return { mark, fraction }; // guarda a fração para apagar a marca quando for atingida
      });

      row.append(name, bar); // rótulo à esquerda, barra à direita
      blocksHost.append(row); // acrescenta a linha à coluna
      blockNodes.set(block.id, { row, fill: blockFill, marks }); // registra para as atualizações seguintes
    }

    fitCountdown(); // a medida só é possível depois que a tela está montada
  }

  // Atualiza a tela a cada verificação do motor.
  function update(snapshot) {
    // Sem bloco em execução (evento encerrado), a barra e a contagem mostram o estado final do evento.
    const focus = snapshot.current ?? {
      remainingSeconds: snapshot.finished ? 0 : snapshot.remainingSeconds, // encerrado: nada mais a contar
      progress: snapshot.finished ? 1 : snapshot.progress, // encerrado: barra completa
    };

    clockValue.textContent = formatRemaining(focus.remainingSeconds); // contagem do bloco em execução
    const focusPercent = focus.progress * 100; // progresso do bloco em porcentagem
    fill.style.width = `${focusPercent}%`; // avança a barra principal
    track.setAttribute('aria-valuenow', String(Math.round(focusPercent)));

    // Nome do bloco em execução. Após o encerramento, informa que o evento terminou.
    blockTitle.textContent = snapshot.current ? snapshot.current.label || 'Bloco' : 'Evento encerrado';

    const eventPercent = snapshot.progress * 100; // progresso do evento inteiro em porcentagem
    eventFill.style.width = `${eventPercent}%`; // avança a barra fina
    eventTrack.setAttribute('aria-valuenow', String(Math.round(eventPercent)));

    startLabel.textContent = `Início ${formatClock(snapshot.startAt)}`; // horário do clique em Iniciar
    endLabel.textContent = `Término ${formatClock(snapshot.endAt)}`; // término previsto ou real

    for (const block of snapshot.blocks) {
      const node = blockNodes.get(block.id); // linha correspondente a este bloco
      if (!node) continue; // bloco fora da tela atual não tem o que atualizar
      node.row.hidden = !block.pending; // só blocos ainda não iniciados aparecem abaixo da barra principal
      node.fill.style.width = `${block.progress * 100}%`; // avanço do bloco
      for (const entry of node.marks) {
        entry.mark.classList.toggle('passed', block.progress >= entry.fraction); // marca apagada após o aviso
      }
    }
  }

  // Aplica o estado do motor às classes da raiz, que o CSS usa para cores e destaques.
  function setStatus(status) {
    root.classList.toggle('running', status === STATUS.RUNNING); // barras em andamento
    root.classList.toggle('paused', status === STATUS.PAUSED); // indicação de pausa
    root.classList.toggle('finished', status === STATUS.FINISHED); // barras vermelhas ao encerrar
  }

  // Reajusta a contagem quando a tela volta a ficar visível.
  function refit() {
    fitCountdown();
  }

  globalThis.addEventListener?.('resize', fitCountdown); // mantém a contagem proporcional ao redimensionar a janela e ao entrar ou sair da tela cheia

  return { setEvent, update, setStatus, refit };
}
