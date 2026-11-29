/**
 * A week as the runs read and write it: the repository's manifest merged with
 * the copy in storage, the folders scanned to see where the owner put each
 * video, and a video's three files moved together.
 */
import {EXTENSIONS, FOLDERS, MANIFEST_FILE, README_FILE, loadManifest, mergeManifests, parseManifest, saveManifest, serializeManifest, slotFile, type Folder, type Manifest, type Slot} from '../schedule/manifest';
import {seenFromListing, weekReadme, type Seen} from '../schedule/state';
import {joinPath, type Storage} from '../storage/types';

export const weekFolder = (week: string, folder?: Folder): string => (folder ? joinPath(week, folder) : week);

/** The storage copy of a week's manifest, or null when there is none or it cannot be read (the repository's copy then stands alone). */
export async function readStoredManifest(storage: Storage, week: string, log: (line: string) => void): Promise<Manifest | null> {
  const text = await storage.readText(weekFolder(week), MANIFEST_FILE);
  if (text === null) return null;
  try {
    return parseManifest(text, `${storage.where}/${week}/${MANIFEST_FILE}`);
  } catch (error) {
    log(`warning: ${(error as Error).message.split('\n')[0]} It is ignored and will be written again.`);
    return null;
  }
}

/** The week as both copies know it, or null when neither has it. */
export async function openWeek(week: string, storage: Storage | null, log: (line: string) => void): Promise<Manifest | null> {
  const repo = loadManifest(week);
  const stored = storage ? await readStoredManifest(storage, week, log) : null;
  if (repo === null) return stored;
  return mergeManifests(repo, stored);
}

/** Where each file of a week is: the four folders, listed. */
export async function scanWeek(storage: Storage, week: string): Promise<Seen> {
  const listing: Partial<Record<Folder, string[]>> = {};
  for (const folder of FOLDERS) listing[folder] = (await storage.list(weekFolder(week, folder))).map((file) => file.name);
  return seenFromListing(listing);
}

/**
 * Write the week to the repository and, when there is storage, next to its
 * videos, with the README the owner reads. A storage write that fails is
 * reported, not thrown: the repository's copy is the one that counts.
 *
 * `repository: false` writes only the storage copy: for decisions made from
 * the owner's own checkout, which would otherwise be left with changes that
 * collide with the workflows' commits. The next publish run records them.
 */
export async function saveWeek(manifest: Manifest, storage: Storage | null, options: {now: Date; log: (line: string) => void; readme?: boolean; notes?: readonly string[]; repository?: boolean}): Promise<void> {
  const next = {...manifest, updatedAt: options.now.toISOString()};
  if (options.repository !== false) saveManifest(next);
  if (!storage) return;
  try {
    await storage.writeText(weekFolder(next.week), MANIFEST_FILE, serializeManifest(next));
    if (options.readme) await storage.writeText(weekFolder(next.week), README_FILE, weekReadme(next, options.now, options.notes ?? []));
  } catch (error) {
    options.log(`warning: could not write the week's record to ${storage.where}: ${(error as Error).message.split('\n')[0]}`);
  }
}

/**
 * Move a video's .mp4, .srt and .json into one folder, from wherever each of
 * them is (the owner may have moved only the .mp4). Returns what could not be
 * moved, for the log.
 */
export async function moveSlotFiles(storage: Storage, slot: Slot, week: string, seen: Seen, to: Folder): Promise<string[]> {
  const problems: string[] = [];
  for (const extension of EXTENSIONS) {
    const name = slotFile(slot, extension);
    for (const from of seen.get(name) ?? []) {
      if (from === to) continue;
      const result = await storage.move(weekFolder(week, from), name, weekFolder(week, to));
      if (result === 'exists') problems.push(`${name} is in both ${from} and ${to}; the copy in ${from} was left there.`);
      if (result === 'moved') seen.set(name, [...(seen.get(name) ?? []).filter((folder) => folder !== from), to]);
    }
  }
  return problems;
}

/** Delete a video's files from the given folders (OneDrive keeps them in its recycle bin). */
export async function removeSlotFiles(storage: Storage, slot: Slot, week: string, seen: Seen, from: readonly Folder[]): Promise<void> {
  for (const extension of EXTENSIONS) {
    const name = slotFile(slot, extension);
    for (const folder of seen.get(name) ?? []) {
      if (!from.includes(folder)) continue;
      await storage.remove(weekFolder(week, folder), name);
    }
    seen.set(name, (seen.get(name) ?? []).filter((folder) => !from.includes(folder)));
  }
}
