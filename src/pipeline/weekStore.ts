/**
 * A week as the runs read and write it: the repository's manifest merged with
 * the copy in storage, the folders scanned to see where the owner put each
 * video, and a video's three files moved together.
 */
import {EXTENSIONS, FOLDERS, MANIFEST_FILE, README_FILE, loadManifest, manifestContent, mergeManifests, parseManifest, saveManifest, serializeManifest, slotFile, type Folder, type Manifest, type Slot} from '../schedule/manifest';
import {reservationFor} from '../schedule/settings';
import {seenFromListing, weekReadme, type Seen, type WeekView} from '../schedule/state';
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

/** README.txt without its last "Updated ..." line, to tell whether anything but the time changed. */
const readmeContent = (text: string): string => text.replace(/\nUpdated [^\n]*\n*$/u, '\n');

/**
 * Write the week to the repository and, when there is storage, next to its
 * videos, with the README the owner reads. A storage write that fails is
 * reported, not thrown: the repository's copy is the one that counts.
 *
 * The copy in storage is merged in first, slot by slot, by how far each got
 * (mergeManifests): another run may have recorded a step this one did not
 * see since it read the week, above all an upload (a weekly run takes no
 * lease, and a decision from the owner's checkout writes storage only), and a
 * run working from older data must never drop a video id. Where both copies
 * got as far, this run's copy is the latest decision. Returns what was written.
 *
 * A copy whose content would not change is not written again, so a run with
 * nothing to do leaves the repository without a commit to make and OneDrive
 * without a new version of the file.
 *
 * `repository: false` writes only the storage copy: for decisions made from
 * the owner's own checkout, which would otherwise be left with changes that
 * collide with the workflows' commits. The next publish run records them.
 */
export async function saveWeek(
  manifest: Manifest,
  storage: Storage | null,
  options: {now: Date; log: (line: string) => void; readme?: boolean; notes?: readonly string[]; repository?: boolean; view?: WeekView},
): Promise<Manifest> {
  let next: Manifest = {...manifest, updatedAt: options.now.toISOString()};
  let stored: Manifest | null = null;
  let readable = storage !== null;
  if (storage) {
    try {
      const text = await storage.readText(weekFolder(next.week), MANIFEST_FILE);
      try {
        stored = text === null ? null : parseManifest(text, MANIFEST_FILE);
      } catch {
        // Not a week record: it is written again below.
        stored = null;
      }
    } catch (error) {
      readable = false;
      options.log(`warning: could not read the week's record in ${storage.where}, so it was not written there: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  // This run's copy wins where both got as far; a step only the stored copy has is kept.
  if (stored !== null) next = mergeManifests(next, {...stored, updatedAt: ''});
  const content = manifestContent(next);
  if (options.repository !== false) {
    const current = loadManifest(next.week);
    if (current === null || manifestContent(current) !== content) saveManifest(next);
  }
  if (!storage || !readable) return next;
  try {
    if (stored === null || manifestContent(stored) !== content) await storage.writeText(weekFolder(next.week), MANIFEST_FILE, serializeManifest(next));
    if (options.readme) {
      const text = weekReadme(next, options.now, options.notes ?? [], options.view);
      const before = await storage.readText(weekFolder(next.week), README_FILE);
      if (before === null || readmeContent(before) !== readmeContent(text)) await storage.writeText(weekFolder(next.week), README_FILE, text);
    }
  } catch (error) {
    options.log(`warning: could not write the week's record to ${storage.where}: ${(error as Error).message.split('\n')[0]}`);
  }
  return next;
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

/**
 * Put each made video's .srt and .json in the folder its .mp4 is in: the owner
 * moves only the .mp4 on the phone, and the others follow on the next run that
 * looks at the week. A slot kept free for the owner is left alone, and so is an
 * .mp4 that is in two folders at once (which one is meant is unclear).
 */
export async function tidyCompanions(storage: Storage, manifest: Manifest, seen: Seen, view?: Pick<WeekView, 'reserved'>): Promise<string[]> {
  const problems: string[] = [];
  for (const slot of manifest.slots) {
    if (slot.videoSha256 === null || slot.status === 'reserved') continue;
    if (view && reservationFor(view, slot.date, slot.index, slot.language)) continue;
    const where = seen.get(slotFile(slot, 'mp4')) ?? [];
    if (where.length !== 1) continue;
    const target = where[0]!;
    for (const extension of ['srt', 'json'] as const) {
      const name = slotFile(slot, extension);
      for (const from of [...(seen.get(name) ?? [])]) {
        if (from === target) continue;
        const result = await storage.move(weekFolder(manifest.week, from), name, weekFolder(manifest.week, target));
        if (result === 'exists') problems.push(`${name} is in both ${from} and ${target}; the copy in ${from} was left there.`);
        if (result === 'moved') seen.set(name, [...(seen.get(name) ?? []).filter((folder) => folder !== from), target]);
      }
    }
  }
  return problems;
}
