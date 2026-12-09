/**
 * Checks a file's bytes against the type it claims, before it is stored. The type stored and
 * served is the one returned here, never the browser's claim. Zero-import leaf.
 */

export type VerifiedType =
  | "image/png"
  | "image/jpeg"
  | "application/pdf"
  | "text/markdown"
  | "text/plain";

/** The extension a stored key gets for each verified type. */
export const EXTENSION_OF: Record<VerifiedType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "application/pdf": "pdf",
  "text/markdown": "md",
  "text/plain": "txt",
};

const CLAIMED: Record<string, VerifiedType> = {
  "image/png": "image/png",
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "application/pdf": "application/pdf",
  "text/markdown": "text/markdown",
  "text/x-markdown": "text/markdown",
  "text/plain": "text/plain",
};

/** Browsers send some text files as application/octet-stream; the name says which. */
const BY_EXTENSION: Record<string, VerifiedType> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
};

const LABEL: Record<VerifiedType, string> = {
  "image/png": "a PNG image",
  "image/jpeg": "a JPEG image",
  "application/pdf": "a PDF",
  "text/markdown": "a Markdown file",
  "text/plain": "a text file",
};

export type FileTypeError = "unsupported_type" | "type_mismatch" | "not_text" | "empty_file";

export type FileTypeCheck =
  | { ok: true; type: VerifiedType; ext: string }
  | { ok: false; error: FileTypeError; message: string };

function startsWith(bytes: Uint8Array, signature: number[], at = 0): boolean {
  if (bytes.length < at + signature.length) return false;
  return signature.every((b, i) => bytes[at + i] === b);
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
/** PDF readers accept the header anywhere in the first 1024 bytes. */
const PDF_HEADER_WINDOW = 1024;

function isPdf(bytes: Uint8Array, window = PDF_HEADER_WINDOW): boolean {
  const last = Math.min(bytes.length - PDF.length, window - PDF.length);
  for (let at = 0; at <= last; at++) if (startsWith(bytes, PDF, at)) return true;
  return false;
}

/** The binary type the bytes really are, by signature; null when none matches. */
export function sniffBinaryType(
  bytes: Uint8Array,
  pdfWindow = PDF_HEADER_WINDOW,
): VerifiedType | null {
  if (startsWith(bytes, PNG)) return "image/png";
  if (startsWith(bytes, JPEG)) return "image/jpeg";
  if (isPdf(bytes, pdfWindow)) return "application/pdf";
  return null;
}

/** Valid UTF-8 with no NUL byte. */
export function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** The type a claim stands for, or null when the app doesn't store that type. */
export function claimedType(claimed: string, filename?: string): VerifiedType | null {
  const type = claimed.toLowerCase().split(";")[0].trim();
  if (type in CLAIMED) return CLAIMED[type];
  if (type === "application/octet-stream" || type === "") {
    const extension = filename?.split(".").pop()?.toLowerCase() ?? "";
    return BY_EXTENSION[extension] ?? null;
  }
  return null;
}

function isImage(type: VerifiedType): boolean {
  return type === "image/png" || type === "image/jpeg";
}

function describe(name: string | undefined): string {
  return name ? `"${name}"` : "The file";
}

/**
 * Whether `bytes` are what `claimed` says: PNG, JPEG and PDF by signature, text types as valid
 * UTF-8 with no NUL byte. An image claimed as the other image type is accepted as what it is.
 */
export function verifyFileType(
  bytes: Uint8Array,
  claimed: string,
  filename?: string,
): FileTypeCheck {
  const type = claimedType(claimed, filename);
  if (!type) {
    return {
      ok: false,
      error: "unsupported_type",
      message: `${describe(filename)} is ${claimed || "of unknown type"}, which isn't supported.`,
    };
  }
  if (bytes.length === 0) {
    return { ok: false, error: "empty_file", message: `${describe(filename)} is empty.` };
  }

  if (type.startsWith("text/")) {
    // Only a header at the very start: a text file may mention "%PDF-".
    const actual = sniffBinaryType(bytes, PDF.length);
    if (actual) {
      return {
        ok: false,
        error: "type_mismatch",
        message: `${describe(filename)} claims to be ${LABEL[type]}, but its contents are ${LABEL[actual]}.`,
      };
    }
    if (!isUtf8Text(bytes)) {
      return {
        ok: false,
        error: "not_text",
        message:
          `${describe(filename)} claims to be ${LABEL[type]}, but it isn't UTF-8 text. ` +
          "If it is text, save it as UTF-8 and upload it again.",
      };
    }
    return { ok: true, type, ext: EXTENSION_OF[type] };
  }

  const actual = sniffBinaryType(bytes);
  // A PNG saved as .jpg (or the reverse) is still an image the model reads: stored as what it is.
  if (actual && isImage(actual) && isImage(type)) {
    return { ok: true, type: actual, ext: EXTENSION_OF[actual] };
  }
  if (actual !== type) {
    return {
      ok: false,
      error: "type_mismatch",
      message:
        `${describe(filename)} claims to be ${LABEL[type]}, but its contents ` +
        (actual ? `are ${LABEL[actual]}.` : "don't match that type."),
    };
  }
  return { ok: true, type, ext: EXTENSION_OF[type] };
}
