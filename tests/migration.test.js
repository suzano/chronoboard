import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateEventV1, migrateAll, MIGRATION_STATUS } from '../src/js/models/migration.js';

test('registro sem objeto é marcado como inválido', () => {
  const result = migrateEventV1(null);
  assert.equal(result.status, MIGRATION_STATUS.INVALID);
});

test('horários ausentes ou inválidos tornam o registro inválido e preservam o original', () => {
  const original = { id: 'x', title: 'T', start: '99:00', end: '12:00', warnings: [], blocks: [] };
  const result = migrateEventV1(original);
  assert.equal(result.status, MIGRATION_STATUS.INVALID);
  assert.equal(result.original, original); // o registro original é devolvido intacto
});

test('avisos soltos coexistindo com blocos reais vão para revisão manual', () => {
  const original = {
    title: 'Misto',
    start: '10:00',
    end: '11:00',
    warnings: [{ anchor: 'end', offsetMinutes: -5, message: 'x', signal: 'bip' }],
    blocks: [{ label: 'A', start: '10:00', end: '11:00', message: '', signal: 'bip' }],
  };
  const result = migrateEventV1(original);
  assert.equal(result.status, MIGRATION_STATUS.REVIEW);
  assert.equal(result.event, null);
  assert.ok(result.reasons[0].includes('Avisos soltos coexistem com blocos reais'));
});

test('blocos contíguos cobrindo o período são convertidos', () => {
  const original = {
    title: 'Contíguo',
    start: '10:00',
    end: '11:00',
    warnings: [],
    blocks: [
      { label: 'A', start: '10:00', end: '10:20', message: 'a', signal: 'bip' },
      { label: 'B', start: '10:20', end: '11:00', message: 'b', signal: 'som' },
    ],
  };
  const result = migrateEventV1(original);
  assert.equal(result.status, MIGRATION_STATUS.MIGRATED);
  assert.equal(result.event.durationSeconds, 3600);
  assert.deepEqual(result.event.blocks.map((b) => b.durationSeconds), [1200, 2400]);
  assert.equal(result.event.blocks[0].messageStart, 'a'); // mensagem antiga vira mensagem de início
  assert.equal(result.event.blocks[0].messageEnd, ''); // término começa vazio
  assert.equal('signal' in result.event.blocks[0], false); // bloco não tem sinal na estrutura atual
  assert.equal('color' in result.event.blocks[0], false); // nem cor de barra
});

test('blocos com lacuna entre eles vão para revisão', () => {
  const original = {
    title: 'Lacuna',
    start: '10:00',
    end: '11:00',
    warnings: [],
    blocks: [
      { label: 'A', start: '10:00', end: '10:20', message: '', signal: 'bip' },
      { label: 'B', start: '10:30', end: '11:00', message: '', signal: 'bip' },
    ],
  };
  assert.equal(migrateEventV1(original).status, MIGRATION_STATUS.REVIEW);
});

test('blocos que não chegam ao término do evento vão para revisão', () => {
  const original = {
    title: 'Incompleto',
    start: '10:00',
    end: '11:00',
    warnings: [],
    blocks: [{ label: 'A', start: '10:00', end: '10:30', message: '', signal: 'bip' }],
  };
  const result = migrateEventV1(original);
  assert.equal(result.status, MIGRATION_STATUS.REVIEW);
  assert.ok(result.reasons[0].includes('não cobrem todo o período'));
});

test('blocos sobrepostos vão para revisão', () => {
  const original = {
    title: 'Sobreposto',
    start: '10:00',
    end: '11:00',
    warnings: [],
    blocks: [
      { label: 'A', start: '10:00', end: '10:40', message: '', signal: 'bip' },
      { label: 'B', start: '10:30', end: '11:00', message: '', signal: 'bip' },
    ],
  };
  assert.equal(migrateEventV1(original).status, MIGRATION_STATUS.REVIEW);
});

test('somente avisos soltos viram um bloco geral que cobre o evento inteiro', () => {
  const original = {
    title: 'Só avisos',
    start: '10:00',
    end: '11:00',
    warnings: [{ anchor: 'end', offsetMinutes: -5, message: 'x', signal: 'bip' }],
    blocks: [],
  };
  const result = migrateEventV1(original);
  assert.equal(result.status, MIGRATION_STATUS.MIGRATED);
  assert.equal(result.event.blocks.length, 1);
  assert.equal(result.event.blocks[0].label, 'Geral');
  assert.equal(result.event.durationSeconds, 3600);
  assert.equal(result.event.blocks[0].warnings[0].offsetSeconds, -300); // 5 minutos viram 300 segundos
  assert.equal(result.event.blocks[0].warnings[0].signal.type, 'luminoso'); // "bip" virou sinal luminoso
  assert.equal(result.event.blocks[0].warnings[0].textColor, PALETTE_FIRST); // cor da letra recebe o padrão
});

test('evento antigo sem blocos nem avisos vira um bloco geral', () => {
  const result = migrateEventV1({ title: 'Vazio', start: '10:00', end: '10:30', warnings: [], blocks: [] });
  assert.equal(result.status, MIGRATION_STATUS.MIGRATED);
  assert.equal(result.event.blocks.length, 1);
  assert.equal(result.event.durationSeconds, 1800); // 30 minutos
});

test('migrateAll separa os resultados por status', () => {
  const summary = migrateAll([
    { title: 'ok', start: '10:00', end: '11:00', warnings: [], blocks: [] },
    { title: 'ruim', start: 'x', end: '11:00', warnings: [], blocks: [] },
  ]);
  assert.equal(summary.migrated.length, 1);
  assert.equal(summary.invalid.length, 1);
  assert.equal(summary.review.length, 0);
});

// Cor padrão da paleta, usada pela migração para avisos da versão anterior, que não tinham cor de letra.
const PALETTE_FIRST = '#facc15';
