/**
 * Little Tomato character pack manifest v1: types, limits and a pure validator.
 *
 * The manifest is plain JSON data. This module does not read files, unpack
 * archives, verify real asset hashes, fetch remote resources, execute scripts
 * or touch the DOM, storage or the clock. It only validates the value it is
 * given. `bytes` and `sha256` are declared metadata: a future importer must
 * compare them with the real files before anything is installed.
 *
 * Validation never mutates its input, never returns a partial value and emits
 * issues in a stable order. Messages are English developer diagnostics, not
 * user-facing copy.
 */

export const CHARACTER_PACK_SCHEMA_VERSION = 1;

/** Licenses accepted for the pack itself and for every third-party asset. */
export const CHARACTER_PACK_LICENSES = [
  "CC0-1.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "MIT",
  "Apache-2.0",
] as const;

export type CharacterPackLicense = (typeof CHARACTER_PACK_LICENSES)[number];

/** Fixed roles for v1 assets. Every pack must declare at least one "idle". */
export const CHARACTER_PACK_ROLES = [
  "idle",
  "blink",
  "happy",
  "sleep",
  "walk",
  "drag",
  "focus",
  "break",
  "remind",
] as const;

export type CharacterPackAssetRole = (typeof CHARACTER_PACK_ROLES)[number];

export const CHARACTER_PACK_MAX_ASSETS = 48;
/** 1.5 MB, counted as 1,500,000 bytes. */
export const CHARACTER_PACK_MAX_ASSET_BYTES = 1_500_000;
/** 3 MB, counted as 3,000,000 bytes. */
export const CHARACTER_PACK_MAX_TOTAL_BYTES = 3_000_000;
export const CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS = 32;
export const CHARACTER_PACK_MAX_ID_LENGTH = 64;
export const CHARACTER_PACK_MAX_NAME_LENGTH = 80;
export const CHARACTER_PACK_MAX_VERSION_LENGTH = 64;
export const CHARACTER_PACK_MAX_AUTHOR_LENGTH = 80;
export const CHARACTER_PACK_MAX_COPYRIGHT_LENGTH = 200;
export const CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH = 100;
export const CHARACTER_PACK_MAX_SOURCE_LENGTH = 300;
export const CHARACTER_PACK_MAX_PATH_LENGTH = 200;

export type CharacterPackOriginality = "original" | "authorized";

export type CharacterPackAsset = {
  path: string;
  role: CharacterPackAssetRole;
  bytes: number;
  sha256: string;
};

export type CharacterPackThirdPartyAsset = {
  name: string;
  license: CharacterPackLicense;
  source: string;
};

export type CharacterPackManifest = {
  schemaVersion: typeof CHARACTER_PACK_SCHEMA_VERSION;
  id: string;
  name: string;
  version: string;
  author: string;
  license: CharacterPackLicense;
  copyright: string;
  originality: CharacterPackOriginality;
  aiAssisted: boolean;
  thirdPartyAssets: CharacterPackThirdPartyAsset[];
  preview: string;
  assets: CharacterPackAsset[];
};

export type CharacterPackIssueCode =
  | "INVALID_JSON"
  | "NOT_OBJECT"
  | "REQUIRED"
  | "UNKNOWN_FIELD"
  | "INVALID_TYPE"
  | "UNSUPPORTED_SCHEMA_VERSION"
  | "INVALID_ID"
  | "EMPTY_STRING"
  | "STRING_TOO_LONG"
  | "INVALID_TEXT"
  | "INVALID_VERSION"
  | "INVALID_LICENSE"
  | "INVALID_ORIGINALITY"
  | "INVALID_PATH"
  | "INVALID_ROLE"
  | "INVALID_BYTES"
  | "ASSET_TOO_LARGE"
  | "TOO_MANY_ASSETS"
  | "TOO_MANY_THIRD_PARTY_ASSETS"
  | "INVALID_SHA256"
  | "DUPLICATE_ASSET_PATH"
  | "PREVIEW_NOT_FOUND"
  | "IDLE_ASSET_REQUIRED"
  | "TOTAL_BYTES_EXCEEDED"
  | "RESERVED_ID";

export type ValidationIssue = {
  path: string;
  code: CharacterPackIssueCode;
  message: string;
};

export type CharacterPackValidationOptions = {
  /**
   * Ids the caller has already claimed (for example the built-in character
   * ids). A manifest id that matches one of these is rejected. Comparison is
   * exact and case-sensitive.
   */
  reservedIds?: readonly string[];
};

export type CharacterPackValidationResult =
  | { ok: true; value: CharacterPackManifest }
  | { ok: false; errors: ValidationIssue[] };

type AddIssue = (path: string, code: CharacterPackIssueCode, message: string) => void;

const TOP_LEVEL_FIELDS: ReadonlySet<string> = new Set([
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
]);

const ASSET_FIELDS: ReadonlySet<string> = new Set(["path", "role", "bytes", "sha256"]);
const THIRD_PARTY_ASSET_FIELDS: ReadonlySet<string> = new Set(["name", "license", "source"]);

const LICENSE_SET: ReadonlySet<string> = new Set<string>(CHARACTER_PACK_LICENSES);
const ROLE_SET: ReadonlySet<string> = new Set<string>(CHARACTER_PACK_ROLES);
const ORIGINALITY_SET: ReadonlySet<string> = new Set(["original", "authorized"]);

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const UNSAFE_TEXT_PATTERN = /[\u0000-\u001f\u007f-\u009f<>]/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f-\u009f]/;
const ASSET_PATH_PATTERN =
  /^assets\/(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|webp)$/;
const SEMVER_PATTERN =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function reservedIdsFrom(options: unknown): ReadonlySet<string> {
  if (typeof options !== "object" || options === null) return new Set<string>();
  const raw = (options as { reservedIds?: unknown }).reservedIds;
  if (!Array.isArray(raw)) return new Set<string>();
  const ids = new Set<string>();
  for (const id of raw) {
    if (typeof id === "string") ids.add(id);
  }
  return ids;
}

function reportUnknownFields(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  path: string,
  add: AddIssue,
): void {
  const unknown = Object.keys(record)
    .filter((key) => !allowed.has(key))
    .sort();
  for (const key of unknown) {
    add(`${path}.${key}`, "UNKNOWN_FIELD", `Unknown field ${JSON.stringify(key)} is not allowed.`);
  }
}

function readText(
  record: Record<string, unknown>,
  key: string,
  path: string,
  maxLength: number,
  add: AddIssue,
): string | undefined {
  if (!hasOwn(record, key)) {
    add(path, "REQUIRED", `Missing required field: ${key}.`);
    return undefined;
  }
  const value = record[key];
  if (typeof value !== "string") {
    add(path, "INVALID_TYPE", `${key} must be a string.`);
    return undefined;
  }
  if (value.trim().length === 0) {
    add(path, "EMPTY_STRING", `${key} must not be empty.`);
    return undefined;
  }
  if (value.length > maxLength) {
    add(path, "STRING_TOO_LONG", `${key} must be at most ${maxLength} characters long.`);
    return undefined;
  }
  if (UNSAFE_TEXT_PATTERN.test(value)) {
    add(path, "INVALID_TEXT", `${key} must not contain control characters or angle brackets.`);
    return undefined;
  }
  return value;
}

function readLicense(
  record: Record<string, unknown>,
  key: string,
  path: string,
  add: AddIssue,
): string | undefined {
  if (!hasOwn(record, key)) {
    add(path, "REQUIRED", `Missing required field: ${key}.`);
    return undefined;
  }
  const value = record[key];
  if (typeof value !== "string") {
    add(path, "INVALID_TYPE", `${key} must be a string.`);
    return undefined;
  }
  if (!LICENSE_SET.has(value)) {
    add(
      path,
      "INVALID_LICENSE",
      `${key} must be one of: ${CHARACTER_PACK_LICENSES.join(", ")}.`,
    );
    return undefined;
  }
  return value;
}

/**
 * Lexical checks for a manifest-relative asset path. This is not filesystem
 * validation and never touches a file: a future importer still has to resolve
 * paths, canonicalize names and keep every entry inside the pack directory.
 */
function assetPathProblem(path: string): string | null {
  if (path.length === 0) return "Asset path must not be empty.";
  if (path.length > CHARACTER_PACK_MAX_PATH_LENGTH) {
    return `Asset path must be at most ${CHARACTER_PACK_MAX_PATH_LENGTH} characters long.`;
  }
  if (path.includes("\\")) return "Asset path must use forward slashes, not backslashes.";
  if (CONTROL_CHARACTER_PATTERN.test(path)) {
    return "Asset path must not contain control characters.";
  }
  if (path.includes("%")) return "Asset path must not contain percent-encoded characters.";
  if (path.startsWith("/")) return "Asset path must be relative to the pack root.";
  if (/^[A-Za-z]:/.test(path)) return "Asset path must not start with a drive letter.";
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) {
    return "Asset path must not be a URL or URI.";
  }
  if (path.includes("?") || path.includes("#")) {
    return "Asset path must not contain a query or fragment.";
  }
  if (path.includes("//")) return "Asset path must not contain empty path segments.";
  if (path.endsWith("/")) return "Asset path must not end with a slash.";
  if (!path.startsWith("assets/")) return 'Asset path must start with "assets/".';
  const segments = path.split("/");
  for (const segment of segments) {
    if (segment.length === 0 || segment === "." || segment === "..") {
      return 'Asset path must not contain empty, "." or ".." segments.';
    }
  }
  if (!ASSET_PATH_PATTERN.test(path)) {
    if (!/\.(?:png|webp)$/.test(path)) {
      return "Asset path must end with the lowercase extension .png or .webp.";
    }
    return "Asset path segments must use only ASCII letters, digits, dot, underscore and hyphen, and must start with a letter or digit.";
  }
  return null;
}

/**
 * Validate one character pack manifest value.
 *
 * Returns `{ ok: true, value }` when the manifest is valid. On failure it
 * returns every issue it found, in the documented stable order, and never a
 * partial value. In the specific case where `schemaVersion` is missing,
 * invalid or unsupported, that single gate issue is reported before any other
 * field is read.
 */
export function validateCharacterPack(
  value: unknown,
  options?: CharacterPackValidationOptions,
): CharacterPackValidationResult {
  const errors: ValidationIssue[] = [];
  const add: AddIssue = (path, code, message) => {
    errors.push({ path, code, message });
  };

  if (!isRecord(value)) {
    add("$", "NOT_OBJECT", "Character pack manifest must be a JSON object.");
    return { ok: false, errors };
  }

  // The schema gate runs first: fields of another schema are never read.
  if (!hasOwn(value, "schemaVersion")) {
    add("$.schemaVersion", "REQUIRED", "Missing required field: schemaVersion.");
    return { ok: false, errors };
  }
  const schemaVersion = value.schemaVersion;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion)) {
    add("$.schemaVersion", "INVALID_TYPE", "schemaVersion must be an integer.");
    return { ok: false, errors };
  }
  if (schemaVersion !== CHARACTER_PACK_SCHEMA_VERSION) {
    add(
      "$.schemaVersion",
      "UNSUPPORTED_SCHEMA_VERSION",
      `Unsupported schemaVersion ${schemaVersion}; this validator accepts only schemaVersion ${CHARACTER_PACK_SCHEMA_VERSION}.`,
    );
    return { ok: false, errors };
  }

  reportUnknownFields(value, TOP_LEVEL_FIELDS, "$", add);

  if (!hasOwn(value, "id")) {
    add("$.id", "REQUIRED", "Missing required field: id.");
  } else if (typeof value.id !== "string") {
    add("$.id", "INVALID_TYPE", "id must be a string.");
  } else if (!ID_PATTERN.test(value.id) || value.id.length > CHARACTER_PACK_MAX_ID_LENGTH) {
    add(
      "$.id",
      "INVALID_ID",
      "id must be a lowercase slug: 1-64 characters of a-z, 0-9 and single hyphens.",
    );
  } else if (reservedIdsFrom(options).has(value.id)) {
    add("$.id", "RESERVED_ID", `id "${value.id}" is reserved.`);
  }

  readText(value, "name", "$.name", CHARACTER_PACK_MAX_NAME_LENGTH, add);

  const version = readText(value, "version", "$.version", CHARACTER_PACK_MAX_VERSION_LENGTH, add);
  if (version !== undefined && !SEMVER_PATTERN.test(version)) {
    add("$.version", "INVALID_VERSION", "version must be a SemVer 2.0.0 string such as 1.0.0.");
  }

  readText(value, "author", "$.author", CHARACTER_PACK_MAX_AUTHOR_LENGTH, add);
  readLicense(value, "license", "$.license", add);
  readText(value, "copyright", "$.copyright", CHARACTER_PACK_MAX_COPYRIGHT_LENGTH, add);

  if (!hasOwn(value, "originality")) {
    add("$.originality", "REQUIRED", "Missing required field: originality.");
  } else if (typeof value.originality !== "string") {
    add("$.originality", "INVALID_TYPE", "originality must be a string.");
  } else if (!ORIGINALITY_SET.has(value.originality)) {
    add("$.originality", "INVALID_ORIGINALITY", 'originality must be "original" or "authorized".');
  }

  if (!hasOwn(value, "aiAssisted")) {
    add("$.aiAssisted", "REQUIRED", "Missing required field: aiAssisted.");
  } else if (typeof value.aiAssisted !== "boolean") {
    add("$.aiAssisted", "INVALID_TYPE", "aiAssisted must be a boolean.");
  }

  if (!hasOwn(value, "thirdPartyAssets")) {
    add("$.thirdPartyAssets", "REQUIRED", "Missing required field: thirdPartyAssets.");
  } else {
    const thirdPartyAssets = value.thirdPartyAssets;
    if (!Array.isArray(thirdPartyAssets)) {
      add("$.thirdPartyAssets", "INVALID_TYPE", "thirdPartyAssets must be an array.");
    } else if (thirdPartyAssets.length > CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS) {
      add(
        "$.thirdPartyAssets",
        "TOO_MANY_THIRD_PARTY_ASSETS",
        `thirdPartyAssets must contain at most ${CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS} entries.`,
      );
    } else {
      for (let index = 0; index < thirdPartyAssets.length; index += 1) {
        const item = thirdPartyAssets[index];
        const itemPath = `$.thirdPartyAssets[${index}]`;
        if (!isRecord(item)) {
          add(itemPath, "NOT_OBJECT", "Each thirdPartyAssets entry must be a JSON object.");
          continue;
        }
        reportUnknownFields(item, THIRD_PARTY_ASSET_FIELDS, itemPath, add);
        readText(
          item,
          "name",
          `${itemPath}.name`,
          CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH,
          add,
        );
        readLicense(item, "license", `${itemPath}.license`, add);
        readText(item, "source", `${itemPath}.source`, CHARACTER_PACK_MAX_SOURCE_LENGTH, add);
      }
    }
  }

  let previewPath: string | undefined;
  if (!hasOwn(value, "preview")) {
    add("$.preview", "REQUIRED", "Missing required field: preview.");
  } else if (typeof value.preview !== "string") {
    add("$.preview", "INVALID_TYPE", "preview must be a string.");
  } else {
    const problem = assetPathProblem(value.preview);
    if (problem !== null) {
      add("$.preview", "INVALID_PATH", problem);
    } else {
      previewPath = value.preview;
    }
  }

  if (!hasOwn(value, "assets")) {
    add("$.assets", "REQUIRED", "Missing required field: assets.");
  } else {
    const assets = value.assets;
    if (!Array.isArray(assets)) {
      add("$.assets", "INVALID_TYPE", "assets must be an array.");
    } else if (assets.length > CHARACTER_PACK_MAX_ASSETS) {
      add(
        "$.assets",
        "TOO_MANY_ASSETS",
        `assets must contain at most ${CHARACTER_PACK_MAX_ASSETS} entries.`,
      );
    } else {
      let hasIdle = false;
      let totalBytes = 0;
      const seenPaths = new Set<string>();

      for (let index = 0; index < assets.length; index += 1) {
        const asset = assets[index];
        const assetPath = `$.assets[${index}]`;
        if (!isRecord(asset)) {
          add(assetPath, "NOT_OBJECT", "Each asset must be a JSON object.");
          continue;
        }

        reportUnknownFields(asset, ASSET_FIELDS, assetPath, add);

        if (!hasOwn(asset, "path")) {
          add(`${assetPath}.path`, "REQUIRED", "Missing required field: path.");
        } else if (typeof asset.path !== "string") {
          add(`${assetPath}.path`, "INVALID_TYPE", "path must be a string.");
        } else {
          const problem = assetPathProblem(asset.path);
          if (problem !== null) {
            add(`${assetPath}.path`, "INVALID_PATH", problem);
          }
          if (seenPaths.has(asset.path)) {
            add(`${assetPath}.path`, "DUPLICATE_ASSET_PATH", "Asset paths must be unique.");
          } else {
            seenPaths.add(asset.path);
          }
        }

        if (!hasOwn(asset, "role")) {
          add(`${assetPath}.role`, "REQUIRED", "Missing required field: role.");
        } else if (typeof asset.role !== "string") {
          add(`${assetPath}.role`, "INVALID_TYPE", "role must be a string.");
        } else if (!ROLE_SET.has(asset.role)) {
          add(
            `${assetPath}.role`,
            "INVALID_ROLE",
            `role must be one of: ${CHARACTER_PACK_ROLES.join(", ")}.`,
          );
        } else if (asset.role === "idle") {
          hasIdle = true;
        }

        if (!hasOwn(asset, "bytes")) {
          add(`${assetPath}.bytes`, "REQUIRED", "Missing required field: bytes.");
        } else if (typeof asset.bytes !== "number") {
          add(`${assetPath}.bytes`, "INVALID_TYPE", "bytes must be a number.");
        } else if (!Number.isSafeInteger(asset.bytes) || asset.bytes <= 0) {
          add(`${assetPath}.bytes`, "INVALID_BYTES", "bytes must be a positive safe integer.");
        } else if (asset.bytes > CHARACTER_PACK_MAX_ASSET_BYTES) {
          add(
            `${assetPath}.bytes`,
            "ASSET_TOO_LARGE",
            `bytes must not exceed ${CHARACTER_PACK_MAX_ASSET_BYTES} per asset.`,
          );
        } else {
          totalBytes += asset.bytes;
        }

        if (!hasOwn(asset, "sha256")) {
          add(`${assetPath}.sha256`, "REQUIRED", "Missing required field: sha256.");
        } else if (typeof asset.sha256 !== "string") {
          add(`${assetPath}.sha256`, "INVALID_TYPE", "sha256 must be a string.");
        } else if (!SHA256_PATTERN.test(asset.sha256)) {
          add(
            `${assetPath}.sha256`,
            "INVALID_SHA256",
            "sha256 must be 64 lowercase hexadecimal characters.",
          );
        }
      }

      if (previewPath !== undefined && !seenPaths.has(previewPath)) {
        add("$.preview", "PREVIEW_NOT_FOUND", "preview must match the path of a declared asset.");
      }
      if (!hasIdle) {
        add("$.assets", "IDLE_ASSET_REQUIRED", 'assets must include at least one role "idle".');
      }
      if (totalBytes > CHARACTER_PACK_MAX_TOTAL_BYTES) {
        add(
          "$.assets",
          "TOTAL_BYTES_EXCEEDED",
          `Total declared asset bytes must not exceed ${CHARACTER_PACK_MAX_TOTAL_BYTES}.`,
        );
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: value as unknown as CharacterPackManifest };
}

/**
 * Parse JSON text and validate the resulting manifest in one step.
 *
 * Invalid JSON never throws; it returns one `INVALID_JSON` issue at `$`.
 * A valid JSON value still has to pass the same v1 object checks as
 * `validateCharacterPack`, including the schemaVersion gate.
 */
export function parseCharacterPack(
  json: string,
  options?: CharacterPackValidationOptions,
): CharacterPackValidationResult {
  if (typeof json !== "string") {
    return {
      ok: false,
      errors: [
        {
          path: "$",
          code: "INVALID_JSON",
          message: "Character pack JSON must be a string.",
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {
      ok: false,
      errors: [
        {
          path: "$",
          code: "INVALID_JSON",
          message: "Character pack JSON could not be parsed.",
        },
      ],
    };
  }
  return validateCharacterPack(parsed, options);
}
