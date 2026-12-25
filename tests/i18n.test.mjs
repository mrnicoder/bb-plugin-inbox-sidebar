import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DICTS, LANGUAGE_SETTINGS, resolveLanguage } from '../lib/i18n.ts';

test('en and ru have identical keys', () => {
  assert.deepEqual(Object.keys(DICTS.en).sort(), Object.keys(DICTS.ru).sort());
});

test('no empty values', () => {
  for (const [lang, dict] of Object.entries(DICTS)) {
    for (const [key, value] of Object.entries(dict)) {
      if (typeof value === 'string') assert.notEqual(value.trim(), '', `${lang}.${key} is empty`);
      else assert.equal(typeof value, 'function', `${lang}.${key} must be a string or a function`);
    }
  }
});

test('placeholders keep their argument in both languages', () => {
  for (const dict of Object.values(DICTS)) {
    assert.match(dict.moreCount(7), /7/);
    assert.match(dict.timeMinutes(5), /5/);
    assert.match(dict.timeHours(5), /5/);
    assert.match(dict.timeDays(5), /5/);
    assert.match(dict.renameHint('My thread'), /My thread/);
    assert.match(dict.actionFailed('boom'), /boom/);
    assert.match(dict.styleUsedBy(['A', 'B']), /A, B/);
    assert.match(dict.cliSaved('/tmp/f.json'), /\/tmp\/f\.json/);
    assert.match(dict.cliLoaded('/tmp/f.json'), /\/tmp\/f\.json/);
    assert.match(dict.cliReadFailed('/p', 'boom'), /\/p.*boom/);
    assert.match(dict.cliNotPrefsFields('a, b'), /a, b/);
    assert.match(dict.cliNotPrefsInvalid('why'), /why/);
  }
});

test('relative time units differ per language', () => {
  assert.equal(DICTS.en.timeMinutes(3), '3m');
  assert.equal(DICTS.en.timeHours(2), '2h');
  assert.equal(DICTS.en.timeDays(2), '2d');
  assert.equal(DICTS.ru.timeMinutes(3), '3м');
  assert.equal(DICTS.ru.timeHours(2), '2ч');
  assert.equal(DICTS.ru.timeDays(2), '2д');
});

test('resolveLanguage: auto follows the browser, explicit wins', () => {
  assert.equal(resolveLanguage('auto', 'ru-RU'), 'ru');
  assert.equal(resolveLanguage('auto', 'ru'), 'ru');
  assert.equal(resolveLanguage('auto', 'en-US'), 'en');
  assert.equal(resolveLanguage('auto', 'de-DE'), 'en');
  assert.equal(resolveLanguage('auto', undefined), 'en');
  assert.equal(resolveLanguage(undefined, 'ru-RU'), 'ru'); // settings still loading
  assert.equal(resolveLanguage('en', 'ru-RU'), 'en');
  assert.equal(resolveLanguage('ru', 'en-US'), 'ru');
  assert.equal(resolveLanguage('klingon', 'en-US'), 'en');
});

test('language setting values are auto, en, ru', () => {
  assert.deepEqual([...LANGUAGE_SETTINGS], ['auto', 'en', 'ru']);
});
