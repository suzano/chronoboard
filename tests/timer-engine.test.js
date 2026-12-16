import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlock, createEvent, createWarning, createSignal } from '../src/js/models/event.js';
import { buildSchedule, computeSnapshot, createTimerEngine, STATUS } from '../src/js/services/timer-engine.js';

// Evento de referência: dois blocos sequenciais, de 20 s e 40 s, totalizando 60 s.
// O primeiro bloco tem um aviso 5 s antes do término, ou seja, aos 15 s do evento.
function makeEvent() {
  return createEvent({
    title: 'Evento de teste',
    blocks: [
      createBlock({
        label: 'B1',
        durationSeconds: 20,
        messageStart: 'Início B1',
        messageEnd: 'Fim B1',
        messageColor: '#facc15',
        warnings: [
          createWarning({
            anchor: 'end',
            offsetSeconds: -5,
            message: 'Faltam 5 s',
            textColor: '#ef4444',
            signal: createSignal({ type: 'luminoso', color: '#ef4444' }),
          }),
        ],
      }),
      createBlock({ label: 'B2', durationSeconds: 40, messageStart: 'Início B2' }),
    ],
  });
}

// Relógio monotônico controlado: avança apenas quando o teste manda.
function fakeMonotonic(start = 1000) {
  let now = start; // segundos monotônicos atuais
  return {
    now: () => now,
    advance: (seconds) => {
      now += seconds; // simula a passagem de tempo sem esperar de verdade
    },
  };
}

// Agendador falso: guarda a função de verificação e não executa nada sozinho.
function fakeScheduler() {
  const s = {
    fn: null, // função de tick registrada pelo motor
    ms: null, // intervalo pedido pelo motor
    cleared: 0, // quantas vezes o motor cancelou o agendamento
    set(fn, ms) {
      s.fn = fn;
      s.ms = ms;
      return 1; // identificador fictício do agendamento
    },
    clear() {
      s.cleared += 1;
    },
  };
  return s;
}

// Monta um motor de teste com relógios e agendador controlados, e registra disparos, estados e instantâneos.
function setup({ wall = new Date(2026, 0, 1, 10, 0, 0), start = 1000 } = {}) {
  const mono = fakeMonotonic(start);
  const sched = fakeScheduler();
  let wallNow = wall; // relógio de parede, que os testes podem alterar
  const fired = []; // marcos disparados, na ordem
  const statuses = []; // estados notificados, na ordem
  const ticks = []; // instantâneos recebidos da interface

  const engine = createTimerEngine({
    event: makeEvent(),
    clock: () => wallNow,
    monotonic: mono.now,
    scheduler: sched,
    onFire: (item) => fired.push(item),
    onStatus: (s) => statuses.push(s),
    onTick: (snap) => ticks.push(snap),
  });

  return {
    engine,
    mono,
    sched,
    fired,
    statuses,
    ticks,
    // Avança o tempo decorrido e, se o motor estiver rodando, executa uma verificação como o agendador faria.
    elapse(seconds) {
      mono.advance(seconds);
      if (sched.fn && engine.status() === STATUS.RUNNING) sched.fn();
    },
    // Ajusta o relógio de parede sem mexer no monotônico, simulando mudança de hora do sistema.
    setWall(date) {
      wallNow = date;
    },
  };
}

test('schedule ordena marcos por instante e inclui avisos dentro do bloco', () => {
  const items = buildSchedule(makeEvent());
  assert.deepEqual(items.map((i) => i.type), ['block-start', 'warning', 'block-end', 'block-start', 'block-end']);
  assert.equal(items[1].at, 15); // aviso de -5 s no bloco de 20 s cai aos 15 s do evento
});

test('marcos de bloco não têm sinal; avisos têm sinal e cor da letra', () => {
  const items = buildSchedule(makeEvent());
  const blockStart = items.find((i) => i.type === 'block-start');
  const warning = items.find((i) => i.type === 'warning');
  assert.equal(blockStart.signal, null); // bloco não dispara sinal
  assert.equal(blockStart.message, 'Início B1');
  assert.equal(blockStart.textColor, '#facc15'); // cor da letra vem da configuração do bloco
  assert.equal(warning.textColor, '#ef4444'); // cor da letra do próprio aviso
  assert.equal(warning.signal.type, 'luminoso');
});

test('computeSnapshot calcula progresso e restante do evento inteiro', () => {
  const snap = computeSnapshot(makeEvent(), 30, STATUS.RUNNING);
  assert.equal(snap.progress, 0.5);
  assert.equal(snap.remainingSeconds, 30);
  assert.equal(snap.finished, false);
});

test('computeSnapshot oculta a barra de um bloco ao terminar o tempo dele', () => {
  const snap = computeSnapshot(makeEvent(), 25, STATUS.RUNNING);
  assert.equal(snap.blocks[0].visible, false); // B1 termina aos 20 s
  assert.equal(snap.blocks[1].visible, true);  // B2 ainda está em andamento
});

test('current aponta o bloco em execução com o tempo restante dele', () => {
  const snap = computeSnapshot(makeEvent(), 25, STATUS.RUNNING);
  assert.equal(snap.current.label, 'B2');
  assert.equal(snap.current.remainingSeconds, 35); // B2 termina aos 60 s, faltam 35 s
});

test('current é nulo após finalizar, mesmo antes do término natural', () => {
  const snap = computeSnapshot(makeEvent(), 5, STATUS.FINISHED);
  assert.equal(snap.current, null);
});

test('pending lista apenas os blocos ainda não executados', () => {
  assert.deepEqual(computeSnapshot(makeEvent(), 0, STATUS.IDLE).blocks.map((b) => b.pending), [true, true]);
  assert.deepEqual(computeSnapshot(makeEvent(), 10, STATUS.RUNNING).blocks.map((b) => b.pending), [false, true]); // B2 começa aos 20 s
  assert.deepEqual(computeSnapshot(makeEvent(), 25, STATUS.RUNNING).blocks.map((b) => b.pending), [false, false]);
});

test('start registra o Início no clique e agenda a verificação', () => {
  const t = setup();
  t.engine.start();
  assert.equal(t.engine.status(), STATUS.RUNNING);
  assert.equal(t.sched.ms, 250); // intervalo de verificação definido em TICK_MS
  assert.equal(t.engine.snapshot().startAt.getHours(), 10);
});

test('marco dispara quando o tempo decorrido alcança seu instante, uma única vez', () => {
  const t = setup();
  t.engine.start();
  t.elapse(15); // aviso aos 15 s
  assert.ok(t.fired.some((item) => item.type === 'warning'));
  const countAfter = t.fired.length;
  t.elapse(0.25); // nova verificação sem avanço de marco
  assert.equal(t.fired.length, countAfter); // o mesmo marco não repete
});

test('pausar congela o tempo decorrido e para a verificação', () => {
  const t = setup();
  t.engine.start();
  t.elapse(10);
  t.engine.pause();
  assert.equal(t.engine.status(), STATUS.PAUSED);
  assert.ok(t.sched.cleared >= 1); // o agendamento foi cancelado
  t.mono.advance(100); // o tempo passa com o evento pausado
  assert.equal(t.engine.snapshot().elapsedSeconds, 10); // decorrido continua em 10 s
});

test('pausa estende o término previsto pelo tempo pausado', () => {
  const t = setup({ wall: new Date(2026, 0, 1, 10, 0, 0) });
  t.engine.start();
  const endBefore = t.engine.snapshot().endAt.getTime(); // término inicial: 10:01:00
  t.elapse(10);
  t.engine.pause();
  t.setWall(new Date(2026, 0, 1, 10, 0, 30)); // a pausa dura 30 s no relógio de parede
  t.engine.start(); // retoma
  const endAfter = t.engine.snapshot().endAt.getTime();
  assert.ok(endAfter > endBefore); // o término foi empurrado pelo tempo pausado
});

test('retomar não altera o horário de Início registrado no clique', () => {
  const t = setup({ wall: new Date(2026, 0, 1, 10, 0, 0) });
  t.engine.start();
  const originalStart = t.engine.snapshot().startAt.getTime();
  t.elapse(5);
  t.engine.pause();
  t.setWall(new Date(2026, 0, 1, 10, 2, 0));
  t.engine.start();
  assert.equal(t.engine.snapshot().startAt.getTime(), originalStart);
});

test('mudança da hora do sistema não altera o tempo decorrido', () => {
  const t = setup();
  t.engine.start();
  t.elapse(10);
  t.setWall(new Date(2026, 0, 1, 3, 0, 0)); // hora do sistema recuada em horas
  assert.equal(t.engine.snapshot().elapsedSeconds, 10); // o decorrido usa o relógio monotônico
});

test('finish encerra antes do término e não dispara marcos pendentes', () => {
  const t = setup();
  t.engine.start();
  t.elapse(5);
  t.engine.finish();
  assert.equal(t.engine.status(), STATUS.FINISHED);
  assert.equal(t.fired.some((item) => item.type === 'warning'), false); // o aviso aos 15 s não chegou a disparar
  assert.equal(t.engine.snapshot().finished, true);
});

test('término natural encerra o evento e dispara o marco final', () => {
  const t = setup();
  t.engine.start();
  t.elapse(60);
  assert.equal(t.engine.status(), STATUS.FINISHED);
  assert.ok(t.fired.some((item) => item.type === 'block-end'));
});

test('evento finalizado não pode ser reiniciado', () => {
  const t = setup();
  t.engine.start();
  t.engine.finish();
  assert.equal(t.engine.start(), false); // a chamada é recusada
  assert.equal(t.engine.status(), STATUS.FINISHED);
});

test('pausar antes de iniciar não tem efeito', () => {
  const t = setup();
  assert.equal(t.engine.pause(), false);
  assert.equal(t.engine.status(), STATUS.IDLE);
});
