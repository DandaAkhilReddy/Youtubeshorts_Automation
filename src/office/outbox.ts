/**
 * The handoff, %PUBLIC%\Akhilreddydanda\outbox\day-NN: what the office made of a day, for the owner to watch and for Record
 * day to take. Written by the office account, so Record day treats every byte of it as data from someone else: only the
 * day's storyboards, its photos and its caption files are read, each must be a plain file inside the folder (no link),
 * and each is read once, checked against its SHA-256 and written from those same bytes.
 *
 *   manifest.json                what is in it, the day, the commit it was made from and the words of each narration
 *   repo/<path>                  the storyboards and photos, at their paths in the repository
 *   captions/captions-<Language>.md
 *   previews/<topic>-<language>.mp4
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {z} from 'zod';
import {photoFileSchema} from '../core/storyboard';
import {LANGUAGE_NAMES, OFFICE_LANGUAGES, outboxDir, type OfficeLanguage, type SeriesDay} from './project';

export const MANIFEST_FILE = 'manifest.json';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const entry = z.strictObject({path: z.string().min(1), sha256, bytes: z.number().int().nonnegative()});
export type ManifestEntry = z.infer<typeof entry>;

export const manifestSchema = z.strictObject({
  version: z.literal(1),
  day: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lesson: z.string(),
  title: z.string(),
  createdAt: z.string(),
  /** The commit of the branch the office worked from: a file changed there since is not overwritten. */
  baseCommit: z.string().regex(/^[0-9a-f]{40}$/),
  topics: z.array(z.string()).length(3),
  languages: z.array(z.enum(OFFICE_LANGUAGES)).min(1),
  /** Storyboards and photos, under repo/. */
  files: z.array(entry),
  captions: z.array(entry),
  previews: z.array(entry),
  narration: z.record(z.string(), z.record(z.string(), z.strictObject({spokenSha256: sha256, characters: z.number().int().positive()}))),
});
export type Manifest = z.infer<typeof manifestSchema>;

export const captionsFileName = (language: OfficeLanguage): string => `captions-${LANGUAGE_NAMES[language]}.md`;
export const previewFileName = (topic: string, language: OfficeLanguage): string => `${topic}-${language}.mp4`;

export const sha256Of = (bytes: Buffer): string => crypto.createHash('sha256').update(bytes).digest('hex');

/** The only repository files a handoff may carry: the day's storyboards and the photos of its topics. */
export function allowedRepoFile(file: string, topics: readonly string[]): boolean {
  const story = /^content\/shorts3\/([a-z0-9_-]+)\.json$/.exec(file);
  if (story) return topics.includes(story[1]!);
  const photo = /^public\/photos\/([a-z0-9_-]+)\/([^/\\]+)$/.exec(file);
  return photo !== null && topics.includes(photo[1]!) && photoFileSchema.safeParse(photo[2]).success;
}

/** The largest file read from the outbox, by what it is. */
export const MAX_BYTES = {manifest: 1024 * 1024, storyboard: 2 * 1024 * 1024, photo: 80 * 1024 * 1024, captions: 1024 * 1024, preview: 500 * 1024 * 1024} as const;

const comparable = (file: string): string => (process.platform === 'win32' ? file.toLowerCase() : file);

/** A folder that must be a real folder, not a link or a junction. */
function plainFolder(dir: string): string {
  const stat = fs.lstatSync(dir);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${dir} is not a plain folder; nothing was read from it.`);
  return dir;
}

/** The bytes of a plain file inside `dir`, read once. Refuses links, anything outside the folder and oversized files. */
export function readInside(dir: string, relative: string, maxBytes: number): Buffer {
  const parts = relative.split('/');
  if (path.isAbsolute(relative) || parts.some((part) => part === '' || part === '.' || part === '..' || part.includes('\\') || part.includes(':'))) {
    throw new Error(`Refused the path "${relative}".`);
  }
  const full = path.join(dir, ...parts);
  const stat = fs.lstatSync(full);
  if (!stat.isFile()) throw new Error(`${relative} is not a plain file.`);
  const real = comparable(fs.realpathSync.native(full));
  const root = comparable(fs.realpathSync.native(dir));
  if (!real.startsWith(root + path.sep)) throw new Error(`${relative} points outside the folder.`);
  if (stat.size > maxBytes) throw new Error(`${relative} is ${stat.size} bytes, over the ${maxBytes} allowed.`);
  return fs.readFileSync(full);
}

export type Outbox = {
  dir: string;
  manifest: Manifest;
  files: Array<{path: string; bytes: Buffer}>;
  captions: Array<{name: string; bytes: Buffer}>;
};

/** The manifest of a day's handoff, in plain folders and of that day. */
function readManifest(publicDir: string, day: SeriesDay): {dir: string; manifest: Manifest} {
  const dir = outboxDir(publicDir, day.day);
  if (!fs.existsSync(path.join(dir, MANIFEST_FILE))) {
    throw new Error(`No handoff for day ${day.day}: ${path.join(dir, MANIFEST_FILE)} is not there. The office runs: npm run office -- handoff --day ${day.day}`);
  }
  plainFolder(publicDir);
  plainFolder(path.dirname(dir));
  plainFolder(dir);
  const manifest = manifestSchema.parse(JSON.parse(readInside(dir, MANIFEST_FILE, MAX_BYTES.manifest).toString('utf8')));
  if (manifest.day !== day.day || manifest.lesson !== day.id || [...manifest.topics].sort().join() !== [...day.topics].sort().join()) {
    throw new Error(`The handoff in ${dir} is of day ${manifest.day} (${manifest.lesson}: ${manifest.topics.join(', ')}), not day ${day.day} (${day.id}: ${day.topics.join(', ')}).`);
  }
  return {dir, manifest};
}

/** A file the manifest lists, read once and only as listed. */
function checked(dir: string, listed: ManifestEntry, relative: string, maxBytes: number): Buffer {
  const bytes = readInside(dir, relative, maxBytes);
  if (sha256Of(bytes) !== listed.sha256) throw new Error(`${relative} is not the file the manifest lists (another SHA-256). Hand the day off again.`);
  return bytes;
}

/**
 * Copy the previews a handoff lists into `into`, a folder of the owner's own, for Record day to open there: only the
 * day's videos, each checked like every file of the outbox. The office can write to the shared folder, so nothing in it
 * is opened as it is. Old copies of the day's videos are replaced. Returns the files written.
 */
export function copyPreviews(publicDir: string, day: SeriesDay, into: string): string[] {
  const {dir, manifest} = readManifest(publicDir, day);
  const names = day.topics.flatMap((topic) => OFFICE_LANGUAGES.map((language) => previewFileName(topic, language)));
  const copies = manifest.previews.map((listed) => {
    const name = listed.path.replace(/^previews\//, '');
    if (!names.includes(name) || listed.path !== `previews/${name}`) throw new Error(`The handoff lists "${listed.path}", which is not a preview of day ${day.day}.`);
    return {name, bytes: checked(dir, listed, listed.path, MAX_BYTES.preview)};
  });
  fs.mkdirSync(into, {recursive: true});
  for (const name of names) fs.rmSync(path.join(into, name), {force: true});
  return copies.map(({name, bytes}) => {
    const file = path.join(into, name);
    fs.writeFileSync(file, bytes);
    return file;
  });
}

/** Read and check the handoff of a day. Throws, having written nothing, on anything it does not expect. */
export function readOutbox(publicDir: string, day: SeriesDay): Outbox {
  const {dir, manifest} = readManifest(publicDir, day);
  const files = manifest.files.map((listed) => {
    if (!allowedRepoFile(listed.path, day.topics)) throw new Error(`The handoff lists "${listed.path}", which Record day does not take: only the day's storyboards and photos.`);
    return {path: listed.path, bytes: checked(dir, listed, `repo/${listed.path}`, listed.path.startsWith('content/') ? MAX_BYTES.storyboard : MAX_BYTES.photo)};
  });
  for (const topic of day.topics) {
    if (!files.some((file) => file.path === `content/shorts3/${topic}.json`)) throw new Error(`The handoff has no storyboard of ${topic}.`);
  }
  const names = OFFICE_LANGUAGES.map(captionsFileName);
  const captions = manifest.captions.map((listed) => {
    const name = listed.path.replace(/^captions\//, '');
    if (!names.includes(name) || listed.path !== `captions/${name}`) throw new Error(`The handoff lists "${listed.path}", which is not a captions file.`);
    return {name, bytes: checked(dir, listed, listed.path, MAX_BYTES.captions)};
  });
  return {dir, manifest, files, captions};
}
