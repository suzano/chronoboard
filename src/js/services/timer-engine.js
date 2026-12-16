import { layoutBlocks, resolveWarningSeconds } from '../models/event.js';

export const TICK_MS = 250; // intervalo de verificação; com 250 ms o atraso de disparo fica bem abaixo da margem de 1 s do README

// Estados possíveis do motor; "finished" é terminal e não permite reinício.
export const STATUS = Object.freeze({
  IDLE: 'idle',         // ainda não iniciado
  RUNNING: 'running',   // contando tempo
  PAUSED: 'paused',     // tempo congelado; o término previsto é recalculado
  FINISHED: 'finished', // encerrado pelo término natural ou pelo botão Finalizar
});

// Limita um valor ao intervalo [min, max].
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const defaultScheduler = {
  set: (fn, ms) => setInterval(fn, ms), // agenda a verificação periódica
  clear: (id) => clearInterval(id),     // cancela a verificação
};

// Segundos do relógio monotônico; não retrocede nem muda com ajuste de hora do sistema.
const defaultMonotonic = () => globalThis.performance.now() / 1000;

// Gera a lista ordenada de marcos do evento: início e término de cada bloco, e cada aviso no seu instante.
// Os marcos de bloco não têm sinal; só os avisos disparam sinal.
export function buildSchedule(event) {
  const items = []; // marcos montados antes da ordenação final

  for (const { block, startSeconds, endSeconds } of layoutBlocks(event)) {
    items.push({
      key: `block-start:${block.id}`,  // chave estável para impedir disparo duplicado
      type: 'block-start',
      at: startSeconds,                // início do bloco, em segundos desde o início do evento
      label: block.label,
      message: block.messageStart,     // mensagem de início, que pode ser vazia
      textColor: block.messageColor,   // cor da letra da mensagem de início
      signal: null,                    // bloco não dispara sinal
    });

    for (const warning of block.warnings) {
      items.push({
        key: `warning:${warning.id}`,
        type: 'warning',
        at: startSeconds + resolveWarningSeconds(block, warning), // instante do aviso no tempo do evento
        label: block.label,
        message: warning.message,
        textColor: warning.textColor, // cor da letra definida no aviso
        color: warning.color,         // cor da marca na barra do bloco
        signal: warning.signal,       // sinal do aviso, luminoso ou som
      });
    }

    items.push({
      key: `block-end:${block.id}`,
      type: 'block-end',
      at: endSeconds,                  // término do bloco
      label: block.label,
      message: block.messageEnd,       // mensagem de término, que pode ser vazia
      textColor: block.messageColor,   // mesma cor da letra das mensagens do bloco
      signal: null,                    // bloco não dispara sinal
    });
  }

  return items.sort((a, b) => a.at - b.at); // ordena por instante para que o disparo percorra a lista em ordem
}

// Calcula o estado visível do evento a partir do tempo decorrido, sem depender de relógio ou estado interno.
export function computeSnapshot(event, elapsedInput, status) {
  const total = event.durationSeconds; // duração total do evento, igual à soma dos blocos
  const elapsed = clamp(elapsedInput, 0, total); // decorrido limitado ao intervalo [0, total]

  const blocks = layoutBlocks(event).map(({ block, startSeconds, endSeconds }) => {
    const span = endSeconds - startSeconds; // duração do bloco, sempre positiva pela validação
    return {
      id: block.id,
      label: block.label,
      progress: clamp((elapsed - startSeconds) / span, 0, 1), // fração do bloco já percorrida
      visible: elapsed < endSeconds, // a barra some quando o tempo do bloco acaba
      // Pendente: ainda não começou. Antes do Iniciar, todos os blocos estão pendentes.
      pending: status === STATUS.IDLE || elapsed < startSeconds,
      remainingSeconds: Math.max(0, endSeconds - elapsed), // tempo restante do próprio bloco
    };
  });

  // Bloco em execução: o primeiro ainda visível. Os blocos são sequenciais, então só pode haver um.
  const running = blocks.find((block) => block.visible) ?? null;

  return {
    status,
    elapsedSeconds: elapsed,
    remainingSeconds: total - elapsed, // restante do evento inteiro
    progress: elapsed / total, // fração do evento inteiro já percorrida
    finished: status === STATUS.FINISHED,
    blocks,
    // Após finalizar, não há bloco em execução, mesmo que o término natural ainda não tenha chegado.
    current: status !== STATUS.FINISHED && running
      ? {
          id: running.id,
          label: running.label,
          progress: running.progress,
          remainingSeconds: running.remainingSeconds,
        }
      : null,
  };
}

// Cria o motor de tempo de um evento. Não compartilha estado entre instâncias.
export function createTimerEngine({
  event,
  onFire = () => {},                 // chamado uma vez por marco, com o item e o instante
  onTick = () => {},                 // chamado a cada verificação e a cada transição de estado
  onStatus = () => {},               // chamado apenas quando o estado muda
  clock = () => new Date(),          // relógio de parede, usado para Início e Término exibidos
  monotonic = defaultMonotonic,      // relógio monotônico, usado para medir o tempo decorrido
  tickMs = TICK_MS,
  scheduler = defaultScheduler,
}) {
  const total = event.durationSeconds; // duração do evento em segundos
  const schedule = buildSchedule(event); // marcos ordenados, calculados uma vez
  const fired = new Set(); // chaves dos marcos já disparados, para não repetir nenhum

  let status = STATUS.IDLE;
  let accumulated = 0;     // segundos já decorridos em execução, sem contar pausas
  let runningSince = null; // instante monotônico do último Iniciar ou Retomar
  let startAt = null;      // Date do clique em Iniciar; permanece o mesmo após pausas
  let pausedMs = 0;        // soma, em milissegundos de relógio de parede, de todas as pausas
  let pausedAt = null;     // Date do último Pausar, usado para medir a pausa ao retomar
  let finishedAt = null;   // Date do encerramento
  let timerId = null;      // identificador do agendamento periódico

  // Tempo decorrido sem pausas: soma o trecho em execução atual ao acumulado.
  function elapsed() {
    if (status === STATUS.RUNNING) {
      return clamp(accumulated + (monotonic() - runningSince), 0, total); // trecho atual medido agora
    }
    return clamp(accumulated, 0, total); // parado: vale apenas o acumulado
  }

  // Término exibido: em execução é início + duração + pausas; pausado é o término que ocorreria se retomasse agora.
  function endAt() {
    if (status === STATUS.IDLE) return null; // ainda não há término a calcular
    if (status === STATUS.FINISHED) return finishedAt; // término real do encerramento
    if (status === STATUS.RUNNING) {
      return new Date(startAt.getTime() + total * 1000 + pausedMs); // estendido pelo tempo já pausado
    }
    return new Date(clock().getTime() + (total - accumulated) * 1000); // previsão recalculada enquanto pausado
  }

  // Estado completo exposto para a interface.
  function snapshot() {
    return { ...computeSnapshot(event, elapsed(), status), startAt, endAt: endAt() };
  }

  // Cancela a verificação periódica, se houver.
  function stopTimer() {
    if (timerId !== null) {
      scheduler.clear(timerId); // cancela o agendamento
      timerId = null;           // marca que não há agendamento ativo
    }
  }

  // Atualiza o estado interno antes de notificar quem observa.
  function setStatus(next) {
    status = next;
    onStatus(next);
  }

  // Dispara os marcos devidos até o instante atual, cada um uma única vez.
  function fireDue(now) {
    for (const item of schedule) {
      if (item.at > now) break; // lista ordenada: se este ainda não chegou, os seguintes também não
      if (fired.has(item.key)) continue; // marco já disparado em verificação anterior
      fired.add(item.key);
      onFire(item, now);
    }
  }

  // Verificação periódica: dispara marcos devidos, notifica a interface e encerra ao chegar ao fim.
  function tick() {
    const now = elapsed();
    fireDue(now);
    if (now >= total) {
      complete(); // término natural: os marcos finais já foram disparados acima
      return;
    }
    onTick(snapshot());
  }

  // Encerra o evento: para o relógio, congela o progresso no total e registra o término real.
  function complete() {
    stopTimer();
    accumulated = total;   // progresso congelado no fim
    runningSince = null;   // nenhum trecho em execução permanece
    finishedAt = clock();  // término real, usado na exibição
    setStatus(STATUS.FINISHED);
    onTick(snapshot());
  }

  // Inicia pela primeira vez ou retoma após pausa; não reinicia um evento finalizado.
  function start() {
    if (status === STATUS.IDLE) {
      startAt = clock();   // Início exibido é o instante do clique
      accumulated = 0;     // nenhum tempo decorrido ainda
    } else if (status === STATUS.PAUSED) {
      pausedMs += clock().getTime() - pausedAt.getTime(); // soma a duração desta pausa ao total
      pausedAt = null;     // a pausa foi encerrada
    } else {
      return false;        // já rodando ou finalizado: nenhuma ação
    }

    runningSince = monotonic(); // inicia a medição do novo trecho em execução
    setStatus(STATUS.RUNNING);
    timerId = scheduler.set(tick, tickMs); // agenda as verificações periódicas
    tick();                                 // avalia de imediato para disparar marcos em 0 s
    return true;
  }

  // Congela o tempo decorrido; o término previsto passa a ser recalculado a cada leitura.
  function pause() {
    if (status !== STATUS.RUNNING) return false; // só é possível pausar durante a execução
    accumulated = elapsed();  // grava o trecho decorrido antes de parar
    runningSince = null;      // sem trecho em execução enquanto pausado
    stopTimer();              // para de verificar marcos durante a pausa
    pausedAt = clock();       // registra o início da pausa no relógio de parede
    setStatus(STATUS.PAUSED);
    onTick(snapshot());
    return true;
  }

  // Finaliza manualmente. Marcos ainda não disparados não são emitidos, pois o operador encerrou o evento.
  function finish() {
    if (status !== STATUS.RUNNING && status !== STATUS.PAUSED) return false; // sem execução ativa não há o que encerrar
    complete();
    return true;
  }

  // Libera o agendamento ao desmontar a tela, sem alterar o estado do evento.
  function destroy() {
    stopTimer();
  }

  return {
    start,
    pause,
    finish,
    destroy,
    snapshot,
    status: () => status, // leitura do estado atual
  };
}
