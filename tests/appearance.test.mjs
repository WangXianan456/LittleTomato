import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveColorTheme } from '../src/appearance.ts';

test('system theme follows the system dark preference', () => {
  assert.equal(resolveColorTheme('system', true), 'dark');
  assert.equal(resolveColorTheme('system', false), 'light');
});

test('explicit light and dark themes take priority over the system preference', () => {
  for (const systemDark of [true, false]) {
    assert.equal(resolveColorTheme('light', systemDark), 'light', `light with systemDark=${systemDark}`);
    assert.equal(resolveColorTheme('dark', systemDark), 'dark', `dark with systemDark=${systemDark}`);
  }
});
