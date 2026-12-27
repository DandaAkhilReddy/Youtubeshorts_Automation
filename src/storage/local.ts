/**
 * The storage on this computer: the same folder tree as on OneDrive, under a
 * local directory. Used by the tests, by anyone without OneDrive, and with a
 * folder that the OneDrive app syncs, it is OneDrive without any sign-in.
 */
import fs from 'node:fs';
import path from 'node:path';
import {pathSegments, StorageError, type MoveResult, type Storage, type StoredFile} from './types';

export class LocalStorage implements Storage {
  readonly kind = 'local' as const;
  readonly where: string;

  /** `root` is the directory that holds one folder per week. */
  constructor(private readonly root: string) {
    this.where = root;
  }

  private resolve(folder: string, name?: string): string {
    const segments = pathSegments(folder);
    if (name !== undefined) segments.push(...pathSegments(name));
    return path.join(this.root, ...segments);
  }

  async check(): Promise<string> {
    try {
      fs.mkdirSync(this.root, {recursive: true});
      fs.accessSync(this.root, fs.constants.W_OK);
    } catch (error) {
      throw new StorageError(`The storage folder ${this.root} cannot be written: ${(error as Error).message}`, {reason: 'local-unwritable'});
    }
    return `Folder ${this.root} is ready.`;
  }

  async list(folder: string): Promise<StoredFile[]> {
    const dir = this.resolve(folder);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir, {withFileTypes: true})
      // A ".partial" file is an upload that was cut off; it is not there yet.
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.partial'))
      .map((entry) => ({name: entry.name, size: fs.statSync(path.join(dir, entry.name)).size}))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async upload(localFile: string, folder: string, name: string): Promise<StoredFile> {
    const target = this.resolve(folder, name);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    // Copied under a temporary name and renamed, so a reader never sees half a video.
    const partial = `${target}.partial`;
    fs.copyFileSync(localFile, partial);
    fs.renameSync(partial, target);
    return {name, size: fs.statSync(target).size};
  }

  async writeText(folder: string, name: string, text: string): Promise<void> {
    const target = this.resolve(folder, name);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(`${target}.partial`, text);
    fs.renameSync(`${target}.partial`, target);
  }

  async readText(folder: string, name: string): Promise<string | null> {
    const file = this.resolve(folder, name);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  }

  async exists(folder: string, name: string): Promise<boolean> {
    const file = this.resolve(folder, name);
    return fs.existsSync(file) && fs.statSync(file).isFile();
  }

  async download(folder: string, name: string, localFile: string): Promise<void> {
    const source = this.resolve(folder, name);
    if (!fs.existsSync(source)) throw new StorageError(`There is no ${folder}/${name} in ${this.root}`, {reason: 'not-found'});
    fs.mkdirSync(path.dirname(localFile), {recursive: true});
    fs.copyFileSync(source, localFile);
  }

  async move(folder: string, name: string, toFolder: string): Promise<MoveResult> {
    const source = this.resolve(folder, name);
    const target = this.resolve(toFolder, name);
    if (!fs.existsSync(source)) return 'missing';
    if (source === target) return 'moved';
    if (fs.existsSync(target)) return 'exists';
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.renameSync(source, target);
    return 'moved';
  }

  async remove(folder: string, name: string): Promise<boolean> {
    const file = this.resolve(folder, name);
    if (!fs.existsSync(file)) return false;
    fs.rmSync(file);
    return true;
  }
}
