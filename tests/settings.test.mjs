import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings, minutesToTime, numberFields, timeFields, timeToMinutes, validateSettings } from '../src/settings.ts';

test('settings validate all integer boundaries and empty input', () => {
  assert.equal(validateSettings(defaultSettings), null);
  for (const [key, { min, max }] of Object.entries(numberFields)) {
    for (const value of [min, max]) assert.equal(validateSettings({ ...defaultSettings, [key]: value }), null);
    for (const value of ['', min - 1, max + 1, min + .5, NaN, Infinity]) assert.ok(validateSettings({ ...defaultSettings, [key]: value }));
  }
});

test('quiet hours accept a whole day of minute values and reject empty or out-of-range times', () => {
  assert.equal(validateSettings(defaultSettings), null);
  assert.deepEqual(Object.keys(timeFields).sort(), ['quietEndMinutes', 'quietStartMinutes']);
  for (const [key] of Object.entries(timeFields)) {
    for (const value of [0, 60, 1320, 1439]) assert.equal(validateSettings({ ...defaultSettings, [key]: value }), null);
    for (const value of ['', -1, 1440, 1.5, NaN, Infinity]) assert.ok(validateSettings({ ...defaultSettings, [key]: value }), `${key}=${value}`);
  }
  assert.ok(validateSettings({ ...defaultSettings, quietHours: true, quietStartMinutes: 600, quietEndMinutes: 600 }));
  assert.equal(validateSettings({ ...defaultSettings, quietHours: false, quietStartMinutes: 600, quietEndMinutes: 600 }), null);
});

test('time strings convert to minutes and back', () => {
  assert.equal(minutesToTime(0), '00:00');
  assert.equal(minutesToTime(22 * 60), '22:00');
  assert.equal(minutesToTime(7 * 60), '07:00');
  assert.equal(minutesToTime(1439), '23:59');
  assert.equal(minutesToTime(''), '');
  assert.equal(timeToMinutes('22:00'), 1320);
  assert.equal(timeToMinutes('07:00'), 420);
  assert.equal(timeToMinutes('23:59'), 1439);
  assert.equal(timeToMinutes('24:00'), '');
  assert.equal(timeToMinutes('12:60'), '');
  assert.equal(timeToMinutes('nope'), '');
  assert.equal(timeToMinutes(''), '');
});
