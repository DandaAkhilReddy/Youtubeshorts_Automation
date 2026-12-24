/**
 * `npm run office -- handoff --day N`: the Producer's last step. Checks the day, puts what the owner watches and what
 * Record day takes into the outbox (src/office/outbox.ts) and commits the day's storyboards and photos on the office's
 * local branch. Records nothing and pushes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import {loadConfig} from '../pipeline/config';
import {PATHS, outputPaths} from '../pipeline/paths';
import {topicPhotoDir} from '../pipeline/photos';
import {MANIFEST_FILE, allowedRepoFile, captionsFileName, previewFileName, sha256Of, type Manifest, type ManifestEntry} from './outbox';
import {LANGUAGE_NAMES, dayFolderName, loadOfficeSettings, outboxDir, seriesDay, type OfficeLanguage, type SeriesDay} from './project';
import {git, gitOut, yts, type Runner} from './run';
import {narrationOf, readShort3} from './videos';

export type HandoffOptions = {
  day: number;
  publicDir: string;
  /** Commit the handed-off files on the office's local branch. */
  commit: boolean;
  run: Runner;
  now: Date;
  log: (line: string) => void;
};

/** Where Captions write the day's titles, descriptions and social posts. */
export const captionsSource = (day: number, language: OfficeLanguage): string => path.join(PATHS.out, 'office', dayFolderName(day), captionsFileName(language));

/** The commit of the branch the office worked from, which Record day holds the files against. */
async function baseCommit(run: Runner, branch: string, log: (line: string) => void): Promise<string> {
  const merged = await git(run, PATHS.root, ['merge-base', 'HEAD', `origin/${branch}`]);
  if (merged.code === 0) return merged.stdout.trim();
  log(`WARNING: origin/${branch} is not here (run: npm run office -- sync). The handoff is held against this checkout's HEAD.`);
  return gitOut(run, PATHS.root, ['rev-parse', 'HEAD']);
}

/** The storyboards and photos of the day, as repository paths. */
function dayFiles(day: SeriesDay, log: (line: string) => void): string[] {
  const files: string[] = [];
  for (const topic of day.topics) {
    files.push(`content/shorts3/${topic}.json`);
    const photos = topicPhotoDir(topic);
    if (!fs.existsSync(photos)) continue;
    for (const entry of fs.readdirSync(photos, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = `public/photos/${topic}/${entry.name}`;
      if (entry.isFile() && allowedRepoFile(file, day.topics)) files.push(file);
      else log(`WARNING: ${file} is not a photo the pipeline reads (.jpg, .png, .webp, .mp4, .webm); left out.`);
    }
  }
  return files;
}

export async function handOff(options: HandoffOptions): Promise<{manifest: Manifest; dir: string; warnings: string[]}> {
  const {run, log} = options;
  const warnings: string[] = [];
  const warn = (line: string): void => {
    warnings.push(line);
    log(`WARNING: ${line}`);
  };
  const settings = loadOfficeSettings();
  const config = loadConfig();
  const day = seriesDay(options.day, settings);

  const validated = await yts(run, PATHS.root, ['validate', '--format', 'short3', ...day.topics]);
  if (validated.code !== 0) throw new Error(`Day ${day.day} does not pass validate. Nothing was handed off.`);

  const narration: Manifest['narration'] = {};
  const missing: string[] = [];
  for (const topic of day.topics) {
    const storyboard = readShort3(topic);
    if (storyboard === null) {
      missing.push(`${topic}: no storyboard`);
      continue;
    }
    narration[topic] = {};
    for (const language of settings.languages) {
      const words = narrationOf(storyboard, language, config);
      if (words === null) missing.push(`${topic}: no ${LANGUAGE_NAMES[language]} narration or YouTube text`);
      else narration[topic][language] = {spokenSha256: words.spokenSha256, characters: words.characters};
    }
  }
  for (const language of settings.languages) {
    if (!fs.existsSync(captionsSource(day.day, language))) missing.push(`no ${path.relative(PATHS.root, captionsSource(day.day, language))} (Captions)`);
  }
  if (missing.length > 0) throw new Error(`Day ${day.day} is not ready. Nothing was handed off:\n${missing.map((line) => `  ${line}`).join('\n')}`);

  const dir = outboxDir(options.publicDir, day.day);
  const next = `${dir}.new`;
  fs.rmSync(next, {recursive: true, force: true});
  const add = (relative: string, bytes: Buffer): ManifestEntry => {
    const file = path.join(next, ...relative.split('/'));
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, bytes);
    return {path: relative, sha256: sha256Of(bytes), bytes: bytes.length};
  };

  const repoFiles = dayFiles(day, warn);
  const files = repoFiles.map((file) => ({...add(`repo/${file}`, fs.readFileSync(path.join(PATHS.root, file))), path: file}));
  const captions = settings.languages.map((language) => add(`captions/${captionsFileName(language)}`, fs.readFileSync(captionsSource(day.day, language))));
  const previews: ManifestEntry[] = [];
  for (const topic of day.topics) {
    for (const language of settings.languages) {
      const preview = outputPaths(topic, language, 'preview', 'short3').video;
      if (fs.existsSync(preview)) previews.push(add(`previews/${previewFileName(topic, language)}`, fs.readFileSync(preview)));
      else warn(`no preview of ${topic} (${LANGUAGE_NAMES[language]}): npm run yts -- produce ${topic} --format short3 --silent -l ${language}`);
    }
  }

  const manifest: Manifest = {
    version: 1,
    day: day.day,
    date: day.date,
    lesson: day.id,
    title: day.title,
    createdAt: options.now.toISOString(),
    baseCommit: await baseCommit(run, settings.branch, warn),
    topics: day.topics,
    languages: [...settings.languages],
    files,
    captions,
    previews,
    narration,
  };
  fs.writeFileSync(path.join(next, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  try {
    fs.rmSync(dir, {recursive: true, force: true});
    fs.renameSync(next, dir);
  } catch (error) {
    throw new Error(`Could not replace ${dir}: ${(error as Error).message}. Close any preview that is playing and hand off again.`);
  }

  if (options.commit) await commitHandoff(run, settings.officeBranch, day, repoFiles, warn);
  log(`Handed off day ${day.day} to ${dir}: ${files.length} files, ${captions.length} captions, ${previews.length} previews.`);
  return {manifest, dir, warnings};
}

/** Keep the handed-off day on the office's own branch, so that a later sync merges instead of overwriting it. */
async function commitHandoff(run: Runner, officeBranch: string, day: SeriesDay, files: readonly string[], warn: (line: string) => void): Promise<void> {
  const branch = await gitOut(run, PATHS.root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== officeBranch) {
    warn(`this checkout is on "${branch}", not the office branch "${officeBranch}": nothing was committed.`);
    return;
  }
  await gitOut(run, PATHS.root, ['add', '--', ...files]);
  if ((await git(run, PATHS.root, ['diff', '--cached', '--quiet'])).code === 0) return;
  await gitOut(run, PATHS.root, ['commit', '-m', `office: day ${day.day} handed off`]);
}
