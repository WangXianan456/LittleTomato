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

test('minutesToTime returns empty for non-finite values and clamps finite out-of-range values', () => {
  for (const value of [NaN, Infinity, -Infinity]) assert.equal(minutesToTime(value), '', String(value));
  assert.equal(minutesToTime(-1), '00:00');
  assert.equal(minutesToTime(-60), '00:00');
  assert.equal(minutesToTime(-0.5), '00:00');
  assert.equal(minutesToTime(1440), '23:59');
  assert.equal(minutesToTime(1500), '23:59');
  assert.equal(minutesToTime(Number.MAX_VALUE), '23:59');
});

test('minutesToTime rounds fractional minutes with Math.round before clamping', () => {
  assert.equal(minutesToTime(0.4), '00:00');
  assert.equal(minutesToTime(0.5), '00:01');
  assert.equal(minutesToTime(1.5), '00:02');
  assert.equal(minutesToTime(59.5), '01:00');
  assert.equal(minutesToTime(90.6), '01:31');
  assert.equal(minutesToTime(1438.4), '23:58');
  assert.equal(minutesToTime(1438.5), '23:59');
  assert.equal(minutesToTime(1439.5), '23:59');
});

test('timeToMinutes accepts single-digit hours and both day boundaries', () => {
  assert.equal(timeToMinutes('00:00'), 0);
  assert.equal(timeToMinutes('0:00'), 0);
  assert.equal(timeToMinutes('1:00'), 60);
  assert.equal(timeToMinutes('7:00'), 420);
  assert.equal(timeToMinutes('9:59'), 599);
  assert.equal(timeToMinutes('10:00'), 600);
  assert.equal(timeToMinutes('23:59'), 1439);
});

test('timeToMinutes rejects malformed and out-of-range strings', () => {
  for (const value of [
    '', 'nope', 'ab:cd', '12:ab', '12', '12:', ':00', '12:0', '12:000', '123:00', '1:5',
    '-1:00', '12:-1', '24:00', '23:60', '12:60', '99:99',
    ' 12:00', '12:00 ', '12:00:00', '12:00x', '1.5:00', '+1:00', '12:00\n',
  ]) assert.equal(timeToMinutes(value), '', JSON.stringify(value));
});

test('every minute of the day round-trips through minutesToTime and timeToMinutes', () => {
  for (let minutes = 0; minutes < 1440; minutes += 1) {
    const time = minutesToTime(minutes);
    assert.match(time, /^\d{2}:\d{2}$/);
    assert.equal(timeToMinutes(time), minutes, time);
  }
});
