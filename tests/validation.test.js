import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlock, createEvent, createWarning, createSignal, PALETTE } from '../src/js/models/event.js';
import { validateEvent, isValidEvent, isSoundSource } from '../src/js/models/validation.js';

// Evento válido de referência, com um bloco de 600 s e um aviso de 60 s antes do término.
// Os testes alteram apenas o campo que estão verificando.
function baseEvent(overrides = {}) {
  return createEvent({
    title: 'Prova',
    blocks: [
      createBlock({
        label: 'Parte 1',
        durationSeconds: 600,
        messageStart: 'Início',
        messageEnd: 'Fim',
        messageColor: PALETTE[0],
        warnings: [createWarning({ anchor: 'end', offsetSeconds: -60, message: '1 minuto' })],
      }),
    ],
    ...overrides,
  });
}

test('evento válido não gera erros', () => {
  assert.deepEqual(validateEvent(baseEvent()), []);
  assert.equal(isValidEvent(baseEvent()), true);
});

test('duração do evento é derivada da soma dos blocos', () => {
  const event = baseEvent({
    blocks: [createBlock({ label: 'A', durationSeconds: 60 }), createBlock({ label: 'B', durationSeconds: 40 })],
  });
  assert.equal(event.durationSeconds, 100);
  assert.deepEqual(validateEvent(event), []);
});

test('duração diferente da soma dos blocos é rejeitada', () => {
  const event = baseEvent();
  event.durationSeconds = 1; // valor forjado, como em um arquivo editado à mão
  assert.ok(validateEvent(event).includes('A duração do evento deve ser igual à soma das durações dos blocos.'));
});

test('evento sem blocos internos é rejeitado', () => {
  assert.ok(validateEvent(baseEvent({ blocks: [] })).includes('Informe ao menos um bloco interno.'));
});

test('valor não objeto é rejeitado', () => {
  assert.deepEqual(validateEvent(null), ['Evento inválido.']);
});

test('título vazio ou só com espaços é rejeitado', () => {
  assert.ok(validateEvent(baseEvent({ title: '   ' })).includes('Título é obrigatório.'));
});

test('soma dos blocos acima de 24 horas é rejeitada', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({ label: 'A', durationSeconds: 50000 }), createBlock({ label: 'B', durationSeconds: 50000 })],
  }));
  assert.ok(errors.includes('A soma das durações dos blocos excede 24 horas.'));
});

test('bloco com duração zero é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({ label: 'A', durationSeconds: 0 })],
  }));
  assert.ok(errors.includes('Bloco 1: duração deve ser de 1 segundo a 24 horas.'));
});

test('bloco sem rótulo é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({ label: '  ', durationSeconds: 60 })],
  }));
  assert.ok(errors.includes('Bloco 1: rótulo é obrigatório.'));
});

test('mensagens de início e término vazias são aceitas', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({ label: 'A', durationSeconds: 60, messageStart: '', messageEnd: '' })],
  }));
  assert.deepEqual(errors, []); // operador pode deixar as mensagens em branco
});

test('mensagem de início inválida é rejeitada', () => {
  const block = createBlock({ label: 'A', durationSeconds: 60 });
  block.messageStart = 123; // tipo não textual
  const errors = validateEvent(baseEvent({ blocks: [block] }));
  assert.ok(errors.includes('Bloco 1: mensagem ao iniciar inválida.'));
});

test('cor da letra do bloco fora da paleta é rejeitada', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({ label: 'A', durationSeconds: 60, messageColor: '#000000' })],
  }));
  assert.ok(errors.includes('Bloco 1: cor da letra fora da paleta.'));
});

test('bloco sem sinal e sem cor de barra é aceito', () => {
  const block = createBlock({ label: 'A', durationSeconds: 60 });
  delete block.signal; // a estrutura atual não tem sinal de bloco
  delete block.color;  // nem cor de barra de bloco
  assert.deepEqual(validateEvent(baseEvent({ blocks: [block] })), []);
});

test('aviso com deslocamento fora do bloco é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({ anchor: 'end', offsetSeconds: -120, message: 'x' })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: horário fora do período do bloco.'));
});

test('aviso com âncora inválida é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [{ ...createWarning(), anchor: 'meio' }],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: âncora inválida.'));
});

test('aviso com deslocamento fracionário é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({ anchor: 'start', offsetSeconds: 1.5 })],
    })],
  }));
  assert.ok(errors.some((e) => e.includes('número inteiro de segundos')));
});

test('cor da barra do aviso fora da paleta é rejeitada', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({ anchor: 'start', offsetSeconds: 0, color: '#123456' })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: cor da barra fora da paleta.'));
});

test('cor da letra do aviso fora da paleta é rejeitada', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({ anchor: 'start', offsetSeconds: 0, textColor: '#123456' })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: cor da letra fora da paleta.'));
});

test('sinal luminoso do aviso exige cor da paleta', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({
        anchor: 'start',
        offsetSeconds: 0,
        signal: { type: 'luminoso', color: '#999999', source: null },
      })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: cor do sinal luminoso fora da paleta.'));
});

test('tipo de sinal "bip" é rejeitado na estrutura atual', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({
        anchor: 'start',
        offsetSeconds: 0,
        signal: { type: 'bip', color: PALETTE[0], source: null },
      })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: tipo de sinal inválido.'));
});

test('fonte sonora aceita predefinidos e uploads com identificador', () => {
  assert.equal(isSoundSource('preset:chime'), true);
  assert.equal(isSoundSource('upload:abc-123'), true);
  assert.equal(isSoundSource('preset:buzina'), false); // predefinido desconhecido
  assert.equal(isSoundSource('upload:'), false); // upload sem identificador
  assert.equal(isSoundSource('https://exemplo.com/a.mp3'), false); // URL externa não é aceita
});

test('som de aviso com fonte inválida é rejeitado', () => {
  const errors = validateEvent(baseEvent({
    blocks: [createBlock({
      label: 'A',
      durationSeconds: 60,
      warnings: [createWarning({
        anchor: 'start',
        offsetSeconds: 0,
        signal: createSignal({ type: 'som', source: 'preset:buzina' }),
      })],
    })],
  }));
  assert.ok(errors.includes('Bloco 1 - Aviso 1: som inválido (escolha um predefinido ou envie um arquivo).'));
});

test('logo com referência inválida é rejeitado', () => {
  const errors = validateEvent(baseEvent({ branding: { institutionLogoId: '', departmentLogoId: null } }));
  assert.ok(errors.includes('Logo da instituição inválido.'));
});
