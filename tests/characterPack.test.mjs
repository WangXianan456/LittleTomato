import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CHARACTER_PACK_LICENSES,
  CHARACTER_PACK_MAX_ASSETS,
  CHARACTER_PACK_MAX_ASSET_BYTES,
  CHARACTER_PACK_MAX_AUTHOR_LENGTH,
  CHARACTER_PACK_MAX_COPYRIGHT_LENGTH,
  CHARACTER_PACK_MAX_ID_LENGTH,
  CHARACTER_PACK_MAX_NAME_LENGTH,
  CHARACTER_PACK_MAX_PATH_LENGTH,
  CHARACTER_PACK_MAX_SOURCE_LENGTH,
  CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS,
  CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH,
  CHARACTER_PACK_MAX_TOTAL_BYTES,
  CHARACTER_PACK_MAX_VERSION_LENGTH,
  CHARACTER_PACK_ROLES,
  CHARACTER_PACK_SCHEMA_VERSION,
  parseCharacterPack,
  validateCharacterPack,
} from "../src/characterPack.ts";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

function validManifest() {
  return {
    schemaVersion: 1,
    id: "little-sprout",
    name: "Little Sprout",
    version: "1.0.0",
    author: "Example Creator",
    license: "CC-BY-4.0",
    copyright: "Copyright 2026 Example Creator",
    originality: "original",
    aiAssisted: false,
    thirdPartyAssets: [],
    preview: "assets/sprout-idle.png",
    assets: [
      {
        path: "assets/sprout-idle.png",
        role: "idle",
        bytes: 2048,
        sha256: HASH_A,
      },
    ],
  };
}

function rejected(result) {
  assert.equal(result.ok, false);
  assert.equal(Object.hasOwn(result, "value"), false);
  assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
  for (const issue of result.errors) {
    assert.equal(typeof issue.path, "string");
    assert.equal(typeof issue.code, "string");
    assert.equal(typeof issue.message, "string");
    assert.ok(issue.message.length > 0);
  }
  return result.errors;
}

function errorKeys(result) {
  return rejected(result).map((issue) => `${issue.path} ${issue.code}`);
}

function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function manyAssets(count) {
  return Array.from({ length: count }, (_, index) => ({
    path: `assets/frame-${String(index).padStart(3, "0")}.png`,
    role: index === 0 ? "idle" : "happy",
    bytes: 1,
    sha256: index % 2 === 0 ? HASH_A : HASH_B,
  }));
}

test("exports the v1 schema constant, allowlists and documented limits", () => {
  assert.equal(CHARACTER_PACK_SCHEMA_VERSION, 1);
  assert.deepEqual(CHARACTER_PACK_LICENSES, [
    "CC0-1.0",
    "CC-BY-4.0",
    "CC-BY-SA-4.0",
    "MIT",
    "Apache-2.0",
  ]);
  assert.deepEqual(CHARACTER_PACK_ROLES, [
    "idle",
    "blink",
    "happy",
    "sleep",
    "walk",
    "drag",
    "focus",
    "break",
    "remind",
  ]);
  assert.ok(CHARACTER_PACK_ROLES.includes("idle"));
  assert.equal(CHARACTER_PACK_MAX_ASSETS, 48);
  assert.equal(CHARACTER_PACK_MAX_ASSET_BYTES, 1_500_000);
  assert.equal(CHARACTER_PACK_MAX_TOTAL_BYTES, 3_000_000);
  assert.ok(CHARACTER_PACK_MAX_TOTAL_BYTES <= 3_000_000);
  assert.ok(CHARACTER_PACK_MAX_ASSET_BYTES <= 1_500_000);
  assert.ok(CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS > 0);
  for (const limit of [
    CHARACTER_PACK_MAX_ID_LENGTH,
    CHARACTER_PACK_MAX_NAME_LENGTH,
    CHARACTER_PACK_MAX_VERSION_LENGTH,
    CHARACTER_PACK_MAX_AUTHOR_LENGTH,
    CHARACTER_PACK_MAX_COPYRIGHT_LENGTH,
    CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH,
    CHARACTER_PACK_MAX_SOURCE_LENGTH,
    CHARACTER_PACK_MAX_PATH_LENGTH,
  ]) {
    assert.ok(Number.isSafeInteger(limit) && limit > 0);
  }
});

test("accepts a minimal v1 manifest and returns the validated value", () => {
  const manifest = validManifest();
  const result = validateCharacterPack(manifest);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, manifest);
  assert.deepEqual(Object.keys(result).sort(), ["ok", "value"]);
});

test("accepts a full pack with nested assets, third-party declarations and AI assistance", () => {
  const manifest = validManifest();
  manifest.id = "autumn-koi";
  manifest.name = "Autumn Koi";
  manifest.version = "2.3.4-beta.1+build.5";
  manifest.author = "Example Studio";
  manifest.license = "CC-BY-SA-4.0";
  manifest.copyright = "Copyright 2026 Example Studio; artwork by Example Illustrator.";
  manifest.originality = "authorized";
  manifest.aiAssisted = true;
  manifest.thirdPartyAssets = [
    {
      name: "Paper texture",
      license: "CC0-1.0",
      source: "https://example.com/paper-texture (creator page, never fetched by the validator)",
    },
    {
      name: "Leaf brush",
      license: "MIT",
      source: "Example brush pack, archived copy in author records",
    },
  ];
  manifest.preview = "assets/koi/idle.png";
  manifest.assets = [
    { path: "assets/koi/idle.png", role: "idle", bytes: 120_000, sha256: "1".repeat(64) },
    { path: "assets/koi/blink.webp", role: "blink", bytes: 80_000, sha256: "2".repeat(64) },
    { path: "assets/koi/happy.png", role: "happy", bytes: 90_000, sha256: "3".repeat(64) },
    { path: "assets/koi/rest/sleep.webp", role: "sleep", bytes: 50_000, sha256: "4".repeat(64) },
  ];

  const result = validateCharacterPack(manifest);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, manifest);
});

test("accepts every allowlisted license on the pack and on a third-party asset", () => {
  for (const license of CHARACTER_PACK_LICENSES) {
    const manifest = validManifest();
    manifest.license = license;
    manifest.thirdPartyAssets = [
      { name: "Texture", license, source: "Creator archive, recorded by the author" },
    ];
    assert.equal(validateCharacterPack(manifest).ok, true, license);
  }
});

test("accepts every role in the fixed enum when an idle asset is present", () => {
  for (const role of CHARACTER_PACK_ROLES) {
    const manifest = validManifest();
    manifest.assets.push({
      path: "assets/second.webp",
      role,
      bytes: 10,
      sha256: HASH_B,
    });
    assert.equal(validateCharacterPack(manifest).ok, true, role);
  }
});

test("rejects every missing top-level and nested required field", () => {
  const topLevel = [
    "schemaVersion",
    "id",
    "name",
    "version",
    "author",
    "license",
    "copyright",
    "originality",
    "aiAssisted",
    "thirdPartyAssets",
    "preview",
    "assets",
  ];
  for (const key of topLevel) {
    const manifest = validManifest();
    delete manifest[key];
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some((issue) => issue.path === `$.${key}` && issue.code === "REQUIRED"),
      `missing ${key}`,
    );
  }

  for (const key of ["path", "role", "bytes", "sha256"]) {
    const manifest = validManifest();
    delete manifest.assets[0][key];
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some((issue) => issue.path === `$.assets[0].${key}` && issue.code === "REQUIRED"),
      `missing asset.${key}`,
    );
  }

  for (const key of ["name", "license", "source"]) {
    const manifest = validManifest();
    manifest.thirdPartyAssets = [{ name: "Texture", license: "CC0-1.0", source: "Archive" }];
    delete manifest.thirdPartyAssets[0][key];
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some(
        (issue) => issue.path === `$.thirdPartyAssets[0].${key}` && issue.code === "REQUIRED",
      ),
      `missing thirdPartyAssets[0].${key}`,
    );
  }
});

test("rejects wrong field types with INVALID_TYPE at the field path", () => {
  const cases = [
    ["schemaVersion", "1"],
    ["id", 1],
    ["name", ["name"]],
    ["version", 1],
    ["author", null],
    ["license", false],
    ["copyright", 0],
    ["originality", true],
    ["aiAssisted", "false"],
    ["thirdPartyAssets", {}],
    ["preview", 0],
    ["assets", {}],
  ];
  for (const [key, value] of cases) {
    const manifest = validManifest();
    manifest[key] = value;
    const result = validateCharacterPack(manifest);
    const errors = rejected(result);
    assert.ok(
      errors.some((issue) => issue.path === `$.${key}` && issue.code === "INVALID_TYPE"),
      `${key} should have INVALID_TYPE`,
    );
  }

  const nested = [
    ["assets", "path", 1, "INVALID_TYPE"],
    ["assets", "role", 1, "INVALID_TYPE"],
    ["assets", "bytes", "2048", "INVALID_TYPE"],
    ["assets", "sha256", 1, "INVALID_TYPE"],
  ];
  for (const [collection, key, value] of nested) {
    const manifest = validManifest();
    manifest[collection][0][key] = value;
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some(
        (issue) => issue.path === `$.${collection}[0].${key}` && issue.code === "INVALID_TYPE",
      ),
      `${collection}[0].${key}`,
    );
  }

  for (const key of ["name", "license", "source"]) {
    const manifest = validManifest();
    manifest.thirdPartyAssets = [{ name: "Texture", license: "CC0-1.0", source: "Archive" }];
    manifest.thirdPartyAssets[0][key] = 12;
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some(
        (issue) => issue.path === `$.thirdPartyAssets[0].${key}` && issue.code === "INVALID_TYPE",
      ),
      `thirdPartyAssets[0].${key}`,
    );
  }

  const badArrayItems = validManifest();
  badArrayItems.assets = [null];
  badArrayItems.thirdPartyAssets = ["text"];
  const errors = rejected(validateCharacterPack(badArrayItems));
  assert.ok(errors.some((issue) => issue.path === "$.assets[0]" && issue.code === "NOT_OBJECT"));
  assert.ok(
    errors.some((issue) => issue.path === "$.thirdPartyAssets[0]" && issue.code === "NOT_OBJECT"),
  );
});

test("the schemaVersion gate rejects missing, mistyped and unknown versions before other fields", () => {
  const missing = validManifest();
  delete missing.schemaVersion;
  missing.id = 0;
  missing.extra = true;
  assert.deepEqual(errorKeys(validateCharacterPack(missing)), ["$.schemaVersion REQUIRED"]);

  for (const schemaVersion of [1.5, "1", null, true, NaN]) {
    const manifest = validManifest();
    manifest.schemaVersion = schemaVersion;
    assert.deepEqual(errorKeys(validateCharacterPack(manifest)), [
      "$.schemaVersion INVALID_TYPE",
    ]);
  }

  for (const schemaVersion of [2, 0, -1]) {
    const manifest = validManifest();
    manifest.schemaVersion = schemaVersion;
    manifest.id = 0;
    manifest.extra = true;
    assert.deepEqual(errorKeys(validateCharacterPack(manifest)), [
      "$.schemaVersion UNSUPPORTED_SCHEMA_VERSION",
    ]);
  }
});

test("rejects ids that are not lowercase slugs and rejects ids reserved by the caller", () => {
  for (const id of [
    "",
    "Tomato",
    "my_pack",
    "-pack",
    "pack-",
    "my--pack",
    "my pack",
    "pack!",
    "a".repeat(CHARACTER_PACK_MAX_ID_LENGTH + 1),
  ]) {
    const manifest = validManifest();
    manifest.id = id;
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some((issue) => issue.path === "$.id" && issue.code === "INVALID_ID"),
      `id ${JSON.stringify(id)}`,
    );
  }

  for (const id of ["a", "a-b", "tomato-2", "a".repeat(CHARACTER_PACK_MAX_ID_LENGTH)]) {
    const manifest = validManifest();
    manifest.id = id;
    assert.equal(validateCharacterPack(manifest).ok, true, id);
  }

  const reserved = ["tomato", "little-sprout"];
  const reservedBefore = [...reserved];
  assert.deepEqual(errorKeys(validateCharacterPack(validManifest(), { reservedIds: reserved })), [
    "$.id RESERVED_ID",
  ]);
  assert.deepEqual(reserved, reservedBefore);
  assert.equal(
    validateCharacterPack(validManifest(), { reservedIds: ["tomato", "peach"] }).ok,
    true,
  );
  assert.deepEqual(
    errorKeys(parseCharacterPack(JSON.stringify(validManifest()), { reservedIds: reserved })),
    ["$.id RESERVED_ID"],
  );
});

test("accepts only the five allowlisted licenses for the pack and third-party entries", () => {
  for (const license of CHARACTER_PACK_LICENSES) {
    const manifest = validManifest();
    manifest.license = license;
    assert.equal(validateCharacterPack(manifest).ok, true, license);
  }

  for (const license of [
    "",
    "All Rights Reserved",
    "all rights reserved",
    "CC-BY-3.0",
    "cc-by-4.0",
    "UNLICENSED",
    "proprietary",
    "MIT ",
  ]) {
    const manifest = validManifest();
    manifest.license = license;
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some((issue) => issue.path === "$.license" && issue.code === "INVALID_LICENSE"),
      JSON.stringify(license),
    );
  }

  const thirdParty = validManifest();
  thirdParty.thirdPartyAssets = [
    { name: "Texture", license: "All Rights Reserved", source: "https://example.com/texture" },
  ];
  assert.deepEqual(errorKeys(validateCharacterPack(thirdParty)), [
    "$.thirdPartyAssets[0].license INVALID_LICENSE",
  ]);
});

test("bounds text fields and rejects empty text, control characters and angle brackets", () => {
  for (const key of ["name", "author", "copyright"]) {
    const empty = validManifest();
    empty[key] = "   ";
    const emptyErrors = rejected(validateCharacterPack(empty));
    assert.ok(
      emptyErrors.some((issue) => issue.path === `$.${key}` && issue.code === "EMPTY_STRING"),
      `${key} empty`,
    );

    const text = "a".repeat(
      {
        name: CHARACTER_PACK_MAX_NAME_LENGTH,
        author: CHARACTER_PACK_MAX_AUTHOR_LENGTH,
        copyright: CHARACTER_PACK_MAX_COPYRIGHT_LENGTH,
      }[key] + 1,
    );
    const long = validManifest();
    long[key] = text;
    const longErrors = rejected(validateCharacterPack(long));
    assert.ok(
      longErrors.some((issue) => issue.path === `$.${key}` && issue.code === "STRING_TOO_LONG"),
      `${key} long`,
    );

    const unsafe = validManifest();
    unsafe[key] = "bad\nvalue <tag>";
    const unsafeErrors = rejected(validateCharacterPack(unsafe));
    assert.ok(
      unsafeErrors.some((issue) => issue.path === `$.${key}` && issue.code === "INVALID_TEXT"),
      `${key} unsafe`,
    );
  }

  const atLimit = validManifest();
  atLimit.name = "n".repeat(CHARACTER_PACK_MAX_NAME_LENGTH);
  atLimit.author = "a".repeat(CHARACTER_PACK_MAX_AUTHOR_LENGTH);
  atLimit.copyright = "c".repeat(CHARACTER_PACK_MAX_COPYRIGHT_LENGTH);
  assert.equal(validateCharacterPack(atLimit).ok, true);

  for (const key of ["name", "source"]) {
    const manifest = validManifest();
    manifest.thirdPartyAssets = [{ name: "Texture", license: "CC0-1.0", source: "Archive" }];
    manifest.thirdPartyAssets[0][key] = " ";
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) =>
          issue.path === `$.thirdPartyAssets[0].${key}` && issue.code === "EMPTY_STRING",
      ),
      key,
    );
    manifest.thirdPartyAssets[0][key] = "x".repeat(
      key === "name"
        ? CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH + 1
        : CHARACTER_PACK_MAX_SOURCE_LENGTH + 1,
    );
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) =>
          issue.path === `$.thirdPartyAssets[0].${key}` && issue.code === "STRING_TOO_LONG",
      ),
      `${key} long`,
    );
  }
});

test("validates version as SemVer 2.0.0 within its length limit", () => {
  for (const version of [
    "0.0.0",
    "1.0.0",
    "1.2.3-alpha.1",
    "1.2.3-alpha.1+build.5",
    "1.0.0+20130313144700",
  ]) {
    const manifest = validManifest();
    manifest.version = version;
    assert.equal(validateCharacterPack(manifest).ok, true, version);
  }

  for (const version of [
    "1",
    "1.0",
    "v1.0.0",
    "01.0.0",
    "1.0.0.0",
    "1.0.0-",
    "1.0.0+",
    "1.0.0 beta",
    "1.0.0-01",
    " 1.0.0",
  ]) {
    const manifest = validManifest();
    manifest.version = version;
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) => issue.path === "$.version" && issue.code === "INVALID_VERSION",
      ),
      JSON.stringify(version),
    );
  }

  const long = validManifest();
  long.version = "1.0.0-" + "a".repeat(CHARACTER_PACK_MAX_VERSION_LENGTH);
  assert.ok(
    rejected(validateCharacterPack(long)).some(
      (issue) => issue.path === "$.version" && issue.code === "STRING_TOO_LONG",
    ),
  );
});

test("rejects unknown fields at every object level, including __proto__, without pollution", () => {
  const topLevel = validManifest();
  topLevel.zeta = true;
  topLevel.alpha = true;
  assert.deepEqual(errorKeys(validateCharacterPack(topLevel)), [
    "$.alpha UNKNOWN_FIELD",
    "$.zeta UNKNOWN_FIELD",
  ]);

  const asset = validManifest();
  asset.assets[0].script = "run something";
  assert.deepEqual(errorKeys(validateCharacterPack(asset)), [
    "$.assets[0].script UNKNOWN_FIELD",
  ]);

  const thirdParty = validManifest();
  thirdParty.thirdPartyAssets = [
    { name: "Texture", license: "CC0-1.0", source: "Archive", url: "https://example.com" },
  ];
  assert.deepEqual(errorKeys(validateCharacterPack(thirdParty)), [
    "$.thirdPartyAssets[0].url UNKNOWN_FIELD",
  ]);

  const json =
    JSON.stringify(validManifest()).slice(0, -1) +
    ',"__proto__":{"polluted":true}}';
  const parsed = JSON.parse(json);
  assert.equal(Object.hasOwn(parsed, "__proto__"), true);
  assert.deepEqual(errorKeys(parseCharacterPack(json)), ["$.__proto__ UNKNOWN_FIELD"]);
  assert.deepEqual(errorKeys(validateCharacterPack(parsed)), ["$.__proto__ UNKNOWN_FIELD"]);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal({}.polluted, undefined);

  const constructorKey = validManifest();
  constructorKey.constructor = {};
  assert.deepEqual(errorKeys(validateCharacterPack(constructorKey)), [
    "$.constructor UNKNOWN_FIELD",
  ]);
});

test("rejects unsafe, absolute, remote, non-image and empty-segment asset paths", () => {
  const invalidPaths = [
    "",
    "assets/../secret.png",
    "assets/a/../../secret.png",
    "assets/./idle.png",
    "assets/a/../b.png",
    "/assets/idle.png",
    "C:/assets/idle.png",
    "C:\\assets\\idle.png",
    "assets\\idle.png",
    "https://example.com/idle.png",
    "http://example.com/idle.png",
    "file:///assets/idle.png",
    "assets/idle.png?x=1",
    "assets/idle.png#frag",
    "assets/%2e%2e/secret.png",
    "assets/idle%20image.png",
    "assets/idle\u0000.png",
    "assets/idle\n.png",
    "assets//idle.png",
    "assets/a//idle.png",
    "assets/idle.png/",
    "assets/",
    "assets/idle",
    "assets/idle.svg",
    "assets/idle.PNG",
    "assets/idle.gif",
    "assets/idle.jpg",
    "assets/idle.jpeg",
    "assets/idle.png.exe",
    "assets/idle.png ",
    " assets/idle.png",
    "other/idle.png",
    "idle.png",
    "assets/.hidden.png",
    "assets/-idle.png",
    "assets/idle name.png",
    `assets/${"a".repeat(CHARACTER_PACK_MAX_PATH_LENGTH)}.png`,
  ];

  for (const path of invalidPaths) {
    const manifest = validManifest();
    manifest.assets[0].path = path;
    manifest.preview = path;
    const errors = rejected(validateCharacterPack(manifest));
    assert.ok(
      errors.some((issue) => issue.path === "$.assets[0].path" && issue.code === "INVALID_PATH"),
      `asset path ${JSON.stringify(path)}`,
    );
    assert.ok(
      errors.some((issue) => issue.path === "$.preview" && issue.code === "INVALID_PATH"),
      `preview path ${JSON.stringify(path)}`,
    );
  }

  for (const path of [
    "assets/idle.png",
    "assets/a/b.webp",
    "assets/frame-01_idle.v2.png",
    "assets/UPPER/Idle.webp",
  ]) {
    const manifest = validManifest();
    manifest.assets[0].path = path;
    manifest.preview = path;
    assert.equal(validateCharacterPack(manifest).ok, true, path);
  }
});

test("rejects duplicate asset paths at the later occurrence", () => {
  const manifest = validManifest();
  manifest.assets.push({ ...manifest.assets[0], role: "happy" });
  assert.deepEqual(errorKeys(validateCharacterPack(manifest)), [
    "$.assets[1].path DUPLICATE_ASSET_PATH",
  ]);

  manifest.assets.push({ ...manifest.assets[0] });
  assert.deepEqual(errorKeys(validateCharacterPack(manifest)), [
    "$.assets[1].path DUPLICATE_ASSET_PATH",
    "$.assets[2].path DUPLICATE_ASSET_PATH",
  ]);
});

test("enforces the asset count and byte limits at their exact boundaries", () => {
  const atCount = validManifest();
  atCount.assets = manyAssets(CHARACTER_PACK_MAX_ASSETS);
  atCount.preview = atCount.assets[0].path;
  assert.equal(validateCharacterPack(atCount).ok, true);

  const overCount = validManifest();
  overCount.assets = manyAssets(CHARACTER_PACK_MAX_ASSETS + 1);
  overCount.preview = overCount.assets[0].path;
  assert.deepEqual(errorKeys(validateCharacterPack(overCount)), ["$.assets TOO_MANY_ASSETS"]);

  const atFile = validManifest();
  atFile.assets[0].bytes = CHARACTER_PACK_MAX_ASSET_BYTES;
  assert.equal(validateCharacterPack(atFile).ok, true);

  const overFile = validManifest();
  overFile.assets[0].bytes = CHARACTER_PACK_MAX_ASSET_BYTES + 1;
  assert.deepEqual(errorKeys(validateCharacterPack(overFile)), [
    "$.assets[0].bytes ASSET_TOO_LARGE",
  ]);

  const atTotal = validManifest();
  atTotal.assets = [
    { path: "assets/a.png", role: "idle", bytes: 1_500_000, sha256: HASH_A },
    { path: "assets/b.png", role: "happy", bytes: 1_500_000, sha256: HASH_B },
  ];
  atTotal.preview = "assets/a.png";
  assert.equal(validateCharacterPack(atTotal).ok, true);

  const overTotal = validManifest();
  overTotal.assets = [
    ...atTotal.assets,
    { path: "assets/c.png", role: "blink", bytes: 1, sha256: HASH_A },
  ];
  overTotal.preview = "assets/a.png";
  assert.deepEqual(errorKeys(validateCharacterPack(overTotal)), [
    "$.assets TOTAL_BYTES_EXCEEDED",
  ]);
});

test("rejects non-positive, non-integer and unsafe byte counts", () => {
  for (const bytes of [0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const manifest = validManifest();
    manifest.assets[0].bytes = bytes;
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) => issue.path === "$.assets[0].bytes" && issue.code === "INVALID_BYTES",
      ),
      String(bytes),
    );
  }
  for (const bytes of ["2048", null, undefined]) {
    const manifest = validManifest();
    manifest.assets[0].bytes = bytes;
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) => issue.path === "$.assets[0].bytes" && issue.code === "INVALID_TYPE",
      ),
      String(bytes),
    );
  }
});

test("rejects malformed sha256 digests except exactly 64 lowercase hex characters", () => {
  for (const digest of [
    "",
    "a".repeat(63),
    "a".repeat(65),
    "A".repeat(64),
    "g".repeat(64),
    "0".repeat(63) + "G",
    " " + "a".repeat(64),
    "a".repeat(64) + " ",
  ]) {
    const manifest = validManifest();
    manifest.assets[0].sha256 = digest;
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) => issue.path === "$.assets[0].sha256" && issue.code === "INVALID_SHA256",
      ),
      JSON.stringify(digest),
    );
  }

  for (const digest of ["0".repeat(64), "f".repeat(64), "0123456789abcdef".repeat(4)]) {
    const manifest = validManifest();
    manifest.assets[0].sha256 = digest;
    assert.equal(validateCharacterPack(manifest).ok, true, digest);
  }
});

test("preview must be a valid asset path that references a declared asset", () => {
  const missing = validManifest();
  missing.preview = "assets/not-declared.png";
  assert.deepEqual(errorKeys(validateCharacterPack(missing)), [
    "$.preview PREVIEW_NOT_FOUND",
  ]);

  const typed = validManifest();
  typed.preview = 42;
  assert.ok(
    rejected(validateCharacterPack(typed)).some(
      (issue) => issue.path === "$.preview" && issue.code === "INVALID_TYPE",
    ),
  );

  const remote = validManifest();
  remote.preview = "https://example.com/idle.png";
  assert.deepEqual(errorKeys(validateCharacterPack(remote)), ["$.preview INVALID_PATH"]);

  const otherAsset = validManifest();
  otherAsset.assets.push({
    path: "assets/second.webp",
    role: "happy",
    bytes: 10,
    sha256: HASH_B,
  });
  otherAsset.preview = "assets/second.webp";
  assert.equal(validateCharacterPack(otherAsset).ok, true);
});

test("roles come from the fixed enum and an idle asset is required", () => {
  const noIdle = validManifest();
  noIdle.assets[0].role = "happy";
  assert.deepEqual(errorKeys(validateCharacterPack(noIdle)), [
    "$.assets IDLE_ASSET_REQUIRED",
  ]);

  for (const role of ["", "Idle", "idle ", "dance", "idle-1"]) {
    const manifest = validManifest();
    manifest.assets[0].role = role;
    assert.ok(
      rejected(validateCharacterPack(manifest)).some(
        (issue) => issue.path === "$.assets[0].role" && issue.code === "INVALID_ROLE",
      ),
      JSON.stringify(role),
    );
  }

  const empty = validManifest();
  empty.assets = [];
  assert.deepEqual(errorKeys(validateCharacterPack(empty)), [
    "$.preview PREVIEW_NOT_FOUND",
    "$.assets IDLE_ASSET_REQUIRED",
  ]);
});

test("limits third-party declarations and rejects declarations that are not objects", () => {
  const manifest = validManifest();
  manifest.thirdPartyAssets = Array.from(
    { length: CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS },
    (_, index) => ({
      name: `Asset ${index}`,
      license: "MIT",
      source: `Author archive ${index}`,
    }),
  );
  assert.equal(validateCharacterPack(manifest).ok, true);

  manifest.thirdPartyAssets.push({ name: "Extra", license: "MIT", source: "Archive" });
  assert.deepEqual(errorKeys(validateCharacterPack(manifest)), [
    "$.thirdPartyAssets TOO_MANY_THIRD_PARTY_ASSETS",
  ]);

  const notObject = validManifest();
  notObject.thirdPartyAssets = [null];
  assert.deepEqual(errorKeys(validateCharacterPack(notObject)), [
    "$.thirdPartyAssets[0] NOT_OBJECT",
  ]);
});

test("parseCharacterPack rejects invalid JSON without throwing and never returns a partial value", () => {
  for (const text of [
    "",
    "   ",
    "{",
    "[1,",
    "not json",
    "{'schemaVersion':1}",
    '{"schemaVersion":1,}',
  ]) {
    let result;
    assert.doesNotThrow(() => {
      result = parseCharacterPack(text);
    });
    assert.equal(result.ok, false, JSON.stringify(text));
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].path, "$");
    assert.equal(result.errors[0].code, "INVALID_JSON");
    assert.equal(Object.hasOwn(result, "value"), false);
  }

  for (const value of [undefined, null, 1, {}, []]) {
    let result;
    assert.doesNotThrow(() => {
      result = parseCharacterPack(value);
    });
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].code, "INVALID_JSON");
  }
});

test("parseCharacterPack applies the object, schemaVersion and options checks", () => {
  for (const text of ["null", "[]", '"text"', "42", "true"]) {
    assert.deepEqual(errorKeys(parseCharacterPack(text)), ["$ NOT_OBJECT"]);
  }

  const future = validManifest();
  future.schemaVersion = 2;
  assert.deepEqual(errorKeys(parseCharacterPack(JSON.stringify(future))), [
    "$.schemaVersion UNSUPPORTED_SCHEMA_VERSION",
  ]);

  const manifest = validManifest();
  const parsed = parseCharacterPack(JSON.stringify(manifest));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value, manifest);
});

test("missing fields, type errors and bad values are all reported in a stable order", () => {
  const manifest = validManifest();
  manifest.zeta = true;
  manifest.alpha = true;
  manifest.name = 42;
  manifest.version = "1.0";
  manifest.license = "All Rights Reserved";
  manifest.originality = "maybe";
  manifest.aiAssisted = "no";
  manifest.thirdPartyAssets = [{ name: "", license: "unknown", source: "" }];
  manifest.preview = "assets/missing.png";
  manifest.assets = [
    { path: "assets/../idle.png", role: "dance", bytes: 0, sha256: "XYZ" },
    { path: "assets/ok.png", role: "happy", bytes: 2_000_000, sha256: HASH_A },
  ];

  const expected = [
    "$.alpha UNKNOWN_FIELD",
    "$.zeta UNKNOWN_FIELD",
    "$.name INVALID_TYPE",
    "$.version INVALID_VERSION",
    "$.license INVALID_LICENSE",
    "$.originality INVALID_ORIGINALITY",
    "$.aiAssisted INVALID_TYPE",
    "$.thirdPartyAssets[0].name EMPTY_STRING",
    "$.thirdPartyAssets[0].license INVALID_LICENSE",
    "$.thirdPartyAssets[0].source EMPTY_STRING",
    "$.assets[0].path INVALID_PATH",
    "$.assets[0].role INVALID_ROLE",
    "$.assets[0].bytes INVALID_BYTES",
    "$.assets[0].sha256 INVALID_SHA256",
    "$.assets[1].bytes ASSET_TOO_LARGE",
    "$.preview PREVIEW_NOT_FOUND",
    "$.assets IDLE_ASSET_REQUIRED",
  ];

  const first = validateCharacterPack(manifest);
  assert.deepEqual(errorKeys(first), expected);
  assert.deepEqual(errorKeys(validateCharacterPack(manifest)), expected);
  for (const issue of first.errors) assert.match(issue.message, /^[\x20-\x7E]+$/);

  const reordered = {};
  for (const key of Object.keys(manifest).reverse()) reordered[key] = manifest[key];
  assert.deepEqual(errorKeys(validateCharacterPack(reordered)), expected);

  const snapshot = structuredClone(manifest);
  assert.deepEqual(errorKeys(validateCharacterPack(deepFreeze(structuredClone(manifest)))), expected);
  assert.deepEqual(validateCharacterPack(manifest), first);
  assert.deepEqual(manifest, snapshot);
});

test("the validator source is pure: no imports, I/O, timers, randomness, DOM or Chinese copy", async () => {
  const source = await readFile(new URL("../src/characterPack.ts", import.meta.url), "utf8");

  assert.equal(/^\s*import\b/m.test(source), false);
  for (const forbidden of [
    "node:",
    "require(",
    "fetch(",
    "XMLHttpRequest",
    "WebSocket",
    "Date.now",
    "new Date",
    "performance.now",
    "setTimeout",
    "setInterval",
    "localStorage",
    "sessionStorage",
    "document.",
    "window.",
    "Math.random",
    "eval(",
    "new Function",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "source must not contain Chinese copy");
});
