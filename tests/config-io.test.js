import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlock, createEvent, createSignal, createWarning } from '../src/js/models/event.js';
import { parseConfig, FORMAT_ID, FORMAT_VERSION } from '../src/js/io/config-io.js';

// Evento válido da estrutura atual, com um bloco de 10 minutos e sem mídias.
function sampleEvent() {
  return createEvent({
    title: 'Prova',
    blocks: [createBlock({ label: 'Parte 1', durationSeconds: 600, messageStart: 'Início', messageEnd: 'Fim' })],
  });
}

// Monta o texto de um backup com o formato, a versão e as mídias indicados.
function backup(events, { version = FORMAT_VERSION, media = [] } = {}) {
  return JSON.stringify({ format: FORMAT_ID, version, events, media });
}

test('formato sem identificador do ChronoBoard é recusado', () => {
  const result = parseConfig(JSON.stringify({ format: 'outro', version: FORMAT_VERSION, events: [] }));
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Arquivo não é uma configuração do ChronoBoard.');
});

test('JSON inválido é recusado', () => {
  const result = parseConfig('{não é json');
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Arquivo não é um JSON válido.');
});

test('versão não suportada é recusada', () => {
  const result = parseConfig(backup([], { version: 99 }));
  assert.equal(result.ok, false);
  assert.ok(result.error.startsWith('Versão de configuração não suportada'));
});

test('lista de eventos ausente é recusada', () => {
  const result = parseConfig(JSON.stringify({ format: FORMAT_ID, version: FORMAT_VERSION }));
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Lista de eventos ausente.');
});

test('backup válido é aceito com seus eventos', () => {
  const result = parseConfig(backup([sampleEvent()]));
  assert.equal(result.ok, true);
  assert.equal(result.events.length, 1);
  assert.equal(result.rejected, 0);
});

test('duração divergente em backup anterior é recalculada a partir dos blocos', () => {
  const event = sampleEvent();
  event.durationSeconds = 1; // valor antigo, digitado à mão antes desta versão
  const result = parseConfig(backup([event]));
  assert.equal(result.ok, true);
  assert.equal(result.events[0].durationSeconds, 600); // a soma dos blocos prevalece
});

test('mensagem de bloco do formato anterior é convertida para mensagem de início', () => {
  const event = sampleEvent();
  event.blocks[0].message = 'Mensagem antiga'; // campo único da versão anterior
  delete event.blocks[0].messageStart;
  delete event.blocks[0].messageEnd;
  const result = parseConfig(backup([event]));
  assert.equal(result.ok, true);
  assert.equal(result.events[0].blocks[0].messageStart, 'Mensagem antiga');
  assert.equal(result.events[0].blocks[0].messageEnd, ''); // término não existia antes
  assert.equal('message' in result.events[0].blocks[0], false); // campo antigo é descartado
});

test('evento sem bloco é recusado com o motivo', () => {
  const event = sampleEvent();
  event.blocks = [];
  const result = parseConfig(backup([event]));
  assert.equal(result.events.length, 0);
  assert.equal(result.rejected, 1);
  assert.ok(result.reasons.includes('Informe ao menos um bloco interno.'));
});

test('evento inválido é descartado e o motivo é informado', () => {
  const invalid = { ...sampleEvent(), title: '' };
  const result = parseConfig(backup([sampleEvent(), invalid]));
  assert.equal(result.ok, true);
  assert.equal(result.events.length, 1);
  assert.equal(result.rejected, 1);
  assert.ok(result.reasons.includes('Título é obrigatório.'));
});

test('evento que referencia mídia ausente é recusado', () => {
  const event = sampleEvent();
  event.blocks[0].warnings = [createWarning({
    anchor: 'end',
    offsetSeconds: -60,
    signal: createSignal({ type: 'som', source: 'upload:ausente-1' }),
  })];
  const result = parseConfig(backup([event]));
  assert.equal(result.events.length, 0);
  assert.equal(result.rejected, 1);
  assert.ok(result.reasons.some((r) => r.includes('mídia referenciada não está no arquivo')));
});

test('evento com mídia presente no arquivo é aceito', () => {
  const event = sampleEvent();
  event.blocks[0].warnings = [createWarning({
    anchor: 'end',
    offsetSeconds: -60,
    signal: createSignal({ type: 'som', source: 'upload:midia-1' }),
  })];
  const media = [{ id: 'midia-1', kind: 'sound', mime: 'audio/mpeg', size: 10, data: 'AAAA' }];
  const result = parseConfig(backup([event], { media }));
  assert.equal(result.events.length, 1);
  assert.equal(result.media.length, 1);
});

test('backup do formato antigo com blocos cobrindo o período é convertido', () => {
  const legacy = {
    id: 'v1-1',
    title: 'Prova antiga',
    start: '10:00',
    end: '12:00',
    warnings: [],
    blocks: [
      { id: 'b1', label: 'Parte 1', start: '10:00', end: '11:00', message: 'x', signal: 'bip' },
      { id: 'b2', label: 'Parte 2', start: '11:00', end: '12:00', message: 'y', signal: 'bip' },
    ],
  };
  const result = parseConfig(JSON.stringify({ format: FORMAT_ID, version: 1, events: [legacy] }));
  assert.equal(result.ok, true);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].durationSeconds, 7200); // duas horas, igual à soma dos blocos
  assert.equal(result.events[0].blocks[0].messageStart, 'x'); // mensagem antiga vira mensagem de início
});

test('backup do formato antigo que a migração não converte fica de fora com motivo', () => {
  const legacy = { id: 'v1-2', title: 'Sem horário', start: 'abc', end: '12:00', warnings: [], blocks: [] };
  const result = parseConfig(JSON.stringify({ format: FORMAT_ID, version: 1, events: [legacy] }));
  assert.equal(result.events.length, 0);
  assert.equal(result.rejected, 1);
  assert.ok(result.reasons.length > 0);
});
