/**
 * Where the week's videos wait for the owner: a folder tree with one folder per
 * week, and Review, Approved, Posted and Skipped inside it. Two backends do the
 * same thing: OneDrive (src/storage/onedrive.ts) and a local folder
 * (src/storage/local.ts), so everything above this interface is tested on a
 * local folder and runs unchanged on OneDrive.
 *
 * Paths are relative to the configured root and use "/" between folders:
 * "2026-W49/Review".
 */

export type StoredFile = {name: string; size: number};

export type MoveResult = 'moved' | 'missing' | 'exists';

export interface Storage {
  readonly kind: 'onedrive' | 'local';
  /** Where the files are, for messages: `OneDrive "YouTube Shorts"`, or a folder path. */
  readonly where: string;
  /** Reach the storage, make sure the root folder exists, and say in one sentence what was found. */
  check(): Promise<string>;
  /** The files (not folders) directly inside a folder; empty when the folder does not exist. */
  list(folder: string): Promise<StoredFile[]>;
  /** Copy a local file to folder/name, replacing a file of that name. Creates the folder. */
  upload(localFile: string, folder: string, name: string): Promise<StoredFile>;
  writeText(folder: string, name: string, text: string): Promise<void>;
  /** The text of a file, or null when there is no such file. */
  readText(folder: string, name: string): Promise<string | null>;
  /** Whether folder/name is a file there right now: one look-up, for a decision that must not rely on an older listing. */
  exists(folder: string, name: string): Promise<boolean>;
  /** Copy folder/name to a local file. Throws when there is no such file. */
  download(folder: string, name: string, localFile: string): Promise<void>;
  /** Move folder/name into toFolder under the same name. Creates toFolder. A file of that name already there is left alone: "exists". */
  move(folder: string, name: string, toFolder: string): Promise<MoveResult>;
  /** Delete folder/name (OneDrive keeps it in its recycle bin). False when there was no such file. */
  remove(folder: string, name: string): Promise<boolean>;
}

/** A failure the owner has to act on: missing secrets, a sign-in that expired, no permission. The message says what to do. */
export class StorageError extends Error {
  readonly reason: string;
  readonly status: number | null;

  constructor(message: string, details: {reason: string; status?: number | null}) {
    super(message);
    this.name = 'StorageError';
    this.reason = details.reason;
    this.status = details.status ?? null;
  }
}

/** Split a relative path into its folders, refusing anything that could climb out of the root. */
export function pathSegments(relative: string): string[] {
  const segments = relative.split('/').filter((segment) => segment.length > 0);
  for (const segment of segments) {
    if (segment === '.' || segment === '..' || segment.includes('\\')) throw new StorageError(`"${relative}" is not a path inside the storage folder`, {reason: 'bad-path'});
  }
  return segments;
}

export const joinPath = (...parts: string[]): string => parts.flatMap((part) => pathSegments(part)).join('/');
