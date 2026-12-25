import test from "node:test";
import assert from "node:assert/strict";
import { characters, cartoonIds, getCharacter } from "../src/characters.ts";

test("character ids are non-empty and unique", () => {
  assert.ok(characters.length > 0, "character roster must not be empty");
  const ids = characters.map(item => item.id);
  for (const id of ids) {
    assert.equal(typeof id, "string");
    assert.ok(id.trim().length > 0, `character id must not be empty: ${JSON.stringify(id)}`);
  }
  assert.equal(new Set(ids).size, ids.length, "character ids must be unique");
});

test("every character has a non-empty name and subtitle", () => {
  for (const character of characters) {
    assert.equal(typeof character.name, "string");
    assert.ok(character.name.trim().length > 0, `${character.id} must have a name`);
    assert.equal(typeof character.subtitle, "string");
    assert.ok(character.subtitle.trim().length > 0, `${character.id} must have a subtitle`);
  }
});

test("cartoonIds only reference registered characters and contain no duplicates", () => {
  const registered = new Set(characters.map(item => item.id));
  assert.equal(new Set(cartoonIds).size, cartoonIds.length, "cartoonIds must not contain duplicates");
  for (const id of cartoonIds) {
    assert.ok(registered.has(id), `cartoonIds references an unknown character: ${id}`);
  }
});

test("getCharacter returns the exact registered character for every known id", () => {
  for (const character of characters) {
    assert.equal(getCharacter(character.id), character);
  }
});

test("getCharacter falls back to tomato for unknown runtime ids", () => {
  const tomato = characters.find(item => item.id === "tomato");
  assert.ok(tomato, "tomato must be registered as the safe default");
  for (const id of ["unknown-character", "TOMATO", "", null, undefined]) {
    assert.equal(getCharacter(id), tomato, `expected tomato for ${String(id)}`);
  }
});
