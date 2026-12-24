/**
 * Record day (`npm run office -- record --day N`, office/windows/Record-Day.ps1): the one step that spends. The owner
 * runs it in their own account, in their own clone, after watching the previews of the outbox. In order:
 *
 *   1. refuses unless the branch's content/recorder.json says "computer"; takes a lock
 *   2. reads the office's handoff as data (src/office/outbox.ts); refuses a file changed on the branch since
 *   3. copies the storyboards and photos in, restores the voice takes, runs validate
 *   4. shows the plan; refuses to pay twice; shows the balance; waits for a typed word before the first render:
 *      RECORD when it spends, GO when every take is recorded already
 *   5. per language: records and renders the three Shorts (`produce --cached` when the take is there), makes the long
 *      video, delivers the folder, keeps the takes, appends the records (dated the day they are for) and pushes them
 *
 * Until a language is delivered, the copied files are put back, so a refusal, a dry run or a recording that failed leaves
 * nothing behind (the paid takes are kept); what a window closed halfway left is put back by the next run.
 * Everything is run through `yts`, the CLI CLAUDE.md documents; nothing retries a paid step by itself.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {loadConfig} from '../pipeline/config';
import {PATHS, outputPaths} from '../pipeline/paths';
import {lessonEpisode, loadLessons, loadManualPosts, type ManualPost} from '../pipeline/topics';
import {copyLessonAside, deliverLanguage, deliveryFolderName, lessonOutputDir, publishDeskNote, type Delivered} from './delivery';
import {formatPlan, parseCredits, planRecording, type RecordPlan, type VideoPlan} from './guard';
import {LEDGER_FILES, MEASURED_DAYS, appendManualPosts, appendTakeRows, measuredVoices, pinnedTestsNote, takeRow, type TakeRow} from './ledger';
import {captionsFileName, readOutbox, type Outbox} from './outbox';
import {LANGUAGE_NAMES, RECORDER_FILE, clearLockHint, dayFolderName, inboxDir, loadOfficeSettings, parseRecorder, recordLockFile, seriesDay, type OfficeLanguage, type SeriesDay} from './project';
import {NO_COMMIT_IDENTITY, commitAndPush, hasCommitIdentity, updateFromOrigin} from './publish-branch';
import {git, gitOut, yts, type Runner} from './run';
import {archiveTakes, restoreTakes} from './takes';
import {RECORDED_FILE, readRecorded, readShort3, type Recorded} from './videos';

export type RecordOptions = {
  day: number;
  publicDir: string;
  /** Where the delivery folders go (the OneDrive folder); needed unless `dryRun`. */
  deliveryRoot: string | null;
  /** The publish desk's folder, for today.md. */
  publishDesk: string | null;
  /** The languages to make; null for all of office.json's. */
  languages: readonly OfficeLanguage[] | null;
  dryRun: boolean;
  run: Runner;
  /** Asks the owner a question and returns what they typed. */
  confirm: (question: string) => Promise<string>;
  log: (line: string) => void;
  now: () => Date;
};

export type RecordResult = {
  status: 'done' | 'dry-run' | 'cancelled';
  plan: RecordPlan | null;
  delivered: Delivered[];
  pushed: boolean;
  warnings: string[];
};

const isLedger = (file: string): boolean => (LEDGER_FILES as readonly string[]).includes(file);
const yes = (answer: string): boolean => /^y(es)?$/i.test(answer.trim());

/** One Record day at a time, in one clone. */
function takeLock(): () => void {
  const file = recordLockFile();
  fs.mkdirSync(path.dirname(file), {recursive: true});
  try {
    fs.writeFileSync(file, `process ${process.pid}, ${new Date().toISOString()}\n`, {flag: 'wx'});
  } catch {
    throw new Error(`Another Record day is running, or one was stopped halfway. ${clearLockHint()}`);
  }
  return () => fs.rmSync(file, {force: true});
}

/** The git blob id of a file's bytes, as `git rev-parse HEAD:<path>` names a committed file. */
const blobId = (bytes: Buffer): string => crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/**
 * Which versions of the office's files Record day has put into this checkout, by blob id. It knows from them what is its
 * own: a file left behind by a run that was stopped, or a version of the office's that an earlier run pushed.
 */
const handedFile = (): string => path.join(PATHS.root, '.cache', 'office', 'handed-files.json');

function loadHanded(): Record<string, string[]> {
  try {
    return JSON.parse(fs.readFileSync(handedFile(), 'utf8')) as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** Refuses a handoff file that someone else changed on the branch since the office made its copy. */
async function refuseChangedUpstream(run: Runner, outbox: Outbox): Promise<void> {
  const base = outbox.manifest.baseCommit;
  if ((await git(run, PATHS.root, ['cat-file', '-e', `${base}^{commit}`])).code !== 0) {
    throw new Error(`The handoff was made from commit ${base.slice(0, 7)}, which this clone does not have. Hand the day off again after npm run office -- sync.`);
  }
  const changed: string[] = [];
  const handed = loadHanded();
  for (const file of outbox.files) {
    if ((await git(run, PATHS.root, ['diff', '--quiet', base, 'HEAD', '--', file.path])).code === 0) continue;
    const head = await git(run, PATHS.root, ['rev-parse', '--verify', '--quiet', `HEAD:${file.path}`]);
    if (head.code === 0 && (head.stdout.trim() === blobId(file.bytes) || handed[file.path]?.includes(head.stdout.trim()))) continue;
    changed.push(file.path);
  }
  if (changed.length > 0) {
    throw new Error(`Changed on the branch since the office made its copy, so not overwritten:\n${changed.map((file) => `  ${file}`).join('\n')}\nThe office runs npm run office -- sync, settles these files and hands the day off again.`);
  }
}

/**
 * What earlier runs left in this checkout. Files that Record day copied in are put back as the branch has them, unless
 * records wait beside them: then they are of a delivered day and are committed with those. Any other change is refused.
 */
async function settleClone(run: Runner): Promise<{records: string[]; handed: string[]}> {
  const status = await gitOut(run, PATHS.root, ['status', '--porcelain', '--untracked-files=all', '--', 'content', 'public/photos', 'tests/fixtures/measured']);
  const changed = status === '' ? [] : status.split('\n').map((line) => line.replace(/^\s*\S{1,2}\s+/, '').replace(/^.* -> /, ''));
  const known = loadHanded();
  const records = changed.filter(isLedger);
  const handed = changed.filter((file) => {
    const full = path.join(PATHS.root, file);
    return known[file] !== undefined && fs.existsSync(full) && known[file].includes(blobId(fs.readFileSync(full)));
  });
  const others = changed.filter((file) => !isLedger(file) && !handed.includes(file));
  if (others.length > 0) {
    throw new Error(
      `This clone has changes of its own:\n${others.map((file) => `  ${file}`).join('\n')}\nNothing was recorded. If you do not need them, put them aside with this line in Command Prompt (git keeps them), then run Record day again:\n  git -C "${PATHS.root}" stash push --include-untracked -- ${others.map((file) => `"${file}"`).join(' ')}`,
    );
  }
  if (records.length > 0) return {records, handed};
  for (const file of handed) {
    if ((await git(run, PATHS.root, ['cat-file', '-e', `HEAD:${file}`])).code === 0) await gitOut(run, PATHS.root, ['checkout', '--quiet', 'HEAD', '--', file]);
    else {
      await gitOut(run, PATHS.root, ['rm', '--quiet', '--cached', '--force', '--ignore-unmatch', '--', file]);
      fs.rmSync(path.join(PATHS.root, file), {force: true});
    }
  }
  return {records, handed: []};
}

/** Put the handoff's files into the clone. Returns how to put back what was there. */
function writeFiles(outbox: Outbox): () => void {
  const before = new Map<string, Buffer | null>();
  // Noted before the first file is written, so that a run stopped in the middle is known too.
  const handed = loadHanded();
  for (const file of outbox.files) handed[file.path] = [...new Set([...(handed[file.path] ?? []), blobId(file.bytes)])];
  fs.mkdirSync(path.dirname(handedFile()), {recursive: true});
  fs.writeFileSync(handedFile(), `${JSON.stringify(handed, null, 2)}\n`);
  for (const file of outbox.files) {
    const target = path.join(PATHS.root, ...file.path.split('/'));
    before.set(target, fs.existsSync(target) ? fs.readFileSync(target) : null);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, file.bytes);
  }
  return () => {
    for (const [target, bytes] of before) {
      if (bytes === null) fs.rmSync(target, {force: true});
      else fs.writeFileSync(target, bytes);
    }
  };
}

type Report = {verify?: {ok?: boolean}; spokenSha256?: string; frames?: number};

/** Record (or re-render) one Short and hold the file to its report. Nothing is retried. */
async function renderShort(run: Runner, video: VideoPlan, log: (line: string) => void): Promise<{frames: number}> {
  const label = `${video.topic} (${LANGUAGE_NAMES[video.language]})`;
  log(`\n${video.action === 'record' ? 'Recording' : 'Rendering'} ${label} ...`);
  const args = ['produce', video.topic, '--format', 'short3', '-l', video.language, ...(video.action === 'reuse' ? ['--cached'] : [])];
  if ((await yts(run, PATHS.root, args)).code !== 0) {
    throw new Error(
      video.action === 'record'
        ? `Recording ${label} stopped. Do not just run it again: check npm run yts -- credits first. A take that was saved in .cache/tts is reused for free.`
        : `Rendering ${label} failed. Nothing was spent: it used the recorded take.`,
    );
  }
  const out = outputPaths(video.topic, video.language, 'final', 'short3');
  const report = JSON.parse(fs.readFileSync(out.report, 'utf8')) as Report;
  if (report.verify?.ok !== true || report.spokenSha256 !== video.words!.spokenSha256 || report.frames === undefined) {
    throw new Error(`${out.report} is not of a verified video of the handed-off words. Nothing of ${label} was delivered.`);
  }
  if ((await yts(run, PATHS.root, ['verify', out.video, '--format', 'short3'])).code !== 0) throw new Error(`${out.video} fails verify.`);
  return {frames: report.frames};
}

/** The long video of one language, from the takes of its Shorts (free), kept aside; null when it failed. */
async function renderLesson(run: Runner, day: SeriesDay, language: OfficeLanguage, log: (line: string) => void): Promise<string | null> {
  log(`\nThe long video of day ${day.day} (${LANGUAGE_NAMES[language]}) ...`);
  if ((await yts(run, PATHS.root, ['lesson', day.id, '-l', language])).code !== 0) return null;
  const video = path.join(lessonOutputDir(day.id), `${day.id}.mp4`);
  if ((await yts(run, PATHS.root, ['verify', video, '--format', 'lesson'])).code !== 0) return null;
  return copyLessonAside(day, language);
}

function writeRecorded(options: RecordOptions, day: SeriesDay, language: OfficeLanguage, videos: readonly VideoPlan[], folder: string, long: string | null): void {
  const before = readRecorded(options.publicDir, day.day);
  const made = videos.map((video) => ({topic: video.topic, language: video.language, spokenSha256: video.words!.spokenSha256, folder}));
  const kept = (before?.videos ?? []).filter((old) => !made.some((video) => video.topic === old.topic && video.language === old.language));
  const recorded: Recorded = {day: day.day, date: day.date, recordedAt: options.now().toISOString(), videos: [...kept, ...made], long: [...(before?.long ?? []).filter((old) => old.language !== language), {language, title: long}]};
  const dir = inboxDir(options.publicDir, day.day);
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, RECORDED_FILE), `${JSON.stringify(recorded, null, 2)}\n`);
}

export async function recordDay(options: RecordOptions): Promise<RecordResult> {
  const {run, log} = options;
  const warnings: string[] = [];
  const warn = (line: string): void => {
    warnings.push(line);
    log(`WARNING: ${line}`);
  };
  const settings = loadOfficeSettings();
  const config = loadConfig();
  const day = seriesDay(options.day, settings);
  const branch = settings.branch;
  if (!options.dryRun && options.deliveryRoot === null) throw new Error('Where should the videos go? Pass --delivery and the folder (Setup-Owner.ps1 asks for it).');
  const nothing = (status: RecordResult['status'], plan: RecordPlan | null): RecordResult => ({status, plan, delivered: [], pushed: false, warnings});

  const release = takeLock();
  try {
    const left = await settleClone(run);
    await updateFromOrigin(run, branch);
    const shown = await git(run, PATHS.root, ['show', `origin/${branch}:${RECORDER_FILE}`]);
    if (shown.code !== 0 || parseRecorder(shown.stdout) !== 'computer') {
      throw new Error(`The recorder switch on ${branch} is "cloud": the cloud routine records the days. Nothing was recorded. To record here instead, turn the routine off in claude.ai, then run Set-Recorder.ps1 computer.`);
    }
    // Asked before anything is paid for: the records of a day are committed and pushed, and that needs a name.
    if (!(await hasCommitIdentity(run))) {
      if (!options.dryRun) throw new Error(`Nothing was recorded: ${NO_COMMIT_IDENTITY}`);
      warn(NO_COMMIT_IDENTITY);
    }

    const outbox = readOutbox(options.publicDir, day);
    const unpushed = Number(await gitOut(run, PATHS.root, ['rev-list', '--count', `origin/${branch}..HEAD`]));
    if ((left.records.length > 0 || unpushed > 0) && !options.dryRun) {
      log('Records of an earlier run are not pushed yet:');
      const sent = await commitAndPush({run, branch, files: [...left.records, ...left.handed], message: 'Record day: records of an earlier run', confirm: options.confirm, log});
      if (!sent) throw new Error('Push the records of the earlier run before recording anything else.');
    }
    await refuseChangedUpstream(run, outbox);
    const undo = writeFiles(outbox);
    const delivered: Delivered[] = [];
    try {
      if (options.deliveryRoot !== null) {
        const restored = await restoreTakes(path.join(options.deliveryRoot, settings.takesFolder), PATHS.ttsCache, run, warn);
        if (restored.length > 0) log(`Restored ${restored.length} voice takes.`);
      }
      if ((await yts(run, PATHS.root, ['validate', '--format', 'short3', ...day.topics])).code !== 0) {
        throw new Error('validate refuses the handed-off storyboards. Nothing was recorded.');
      }

      let languages = options.languages ?? settings.languages;
      const planFor = (): RecordPlan => planRecording({day, languages, settings, config, posts: loadManualPosts(), deliveryRoot: options.deliveryRoot, takesRestored: options.deliveryRoot !== null});
      let plan = planFor();
      log(formatPlan(plan));
      const blocked = plan.videos.filter((video) => video.action === 'blocked');
      if (blocked.length > 0) throw new Error(`Nothing was recorded:\n${blocked.map((video) => `  ${video.topic} (${LANGUAGE_NAMES[video.language]}): ${video.reason}`).join('\n')}`);
      if (plan.confirmDay.length > 0) {
        log(`\nThis day was made before:\n${plan.confirmDay.map((line) => `  ${line}`).join('\n')}`);
        if (!options.dryRun && (await options.confirm(`Type ${day.day} to make it again: `)).trim() !== String(day.day)) return nothing('cancelled', plan);
      }

      if (plan.credits > 0) {
        const balance = await yts(run, PATHS.root, ['credits'], false);
        const left = balance.code === 0 ? parseCredits(balance.stdout) : null;
        if (left === null) {
          if (!options.dryRun) throw new Error('Could not read the ElevenLabs balance (npm run yts -- credits). Nothing was recorded.');
          warn('the ElevenLabs balance could not be read.');
        } else {
          log(`ElevenLabs balance: ${left.toLocaleString('en-US')} credits.`);
          if (left < plan.credits) {
            const english = plan.videos.filter((video) => video.language === 'en').reduce((sum, video) => sum + video.credits, 0);
            const short = `about ${plan.credits.toLocaleString('en-US')} needed, ${left.toLocaleString('en-US')} left`;
            if (languages.length < 2 || !languages.includes('en') || left < english) throw new Error(`Not enough ElevenLabs credits: ${short}. Nothing was recorded.`);
            if (options.dryRun) warn(`not enough for every language (${short}): Record day would offer English only.`);
            else {
              if (!yes(await options.confirm(`Not enough for every language (${short}). Make English only, about ${english.toLocaleString('en-US')} credits? (y/n) `))) return nothing('cancelled', plan);
              languages = ['en'];
              plan = planFor();
            }
          }
        }
      }
      if (options.dryRun) {
        log('\nDry run: nothing was recorded, delivered or pushed.');
        return nothing('dry-run', plan);
      }
      // A word is typed before the first render whatever it costs: Record day also delivers and writes the records.
      const paying = plan.credits > 0;
      const question = paying
        ? `This spends about ${plan.credits.toLocaleString('en-US')} ElevenLabs credits. Type RECORD to go on: `
        : 'Nothing to pay: every take is recorded already. Type GO to render and deliver the day: ';
      if ((await options.confirm(question)).trim() !== (paying ? 'RECORD' : 'GO')) return nothing('cancelled', plan);

      const lessons = loadLessons();
      const storyboards = day.topics.map((topic) => ({topic, storyboard: readShort3(topic)!, episode: lessonEpisode(lessons, topic)}));
      const delivery = options.deliveryRoot!;
      const takesDir = path.join(delivery, settings.takesFolder);
      let pushed = true;
      for (const language of languages) {
        const videos = plan.videos.filter((video) => video.language === language);
        const frames = new Map<string, number>();
        try {
          for (const video of videos) frames.set(video.topic, (await renderShort(run, video, log)).frames);
        } finally {
          // Whatever happened, the takes recorded so far are kept: they were paid for.
          const archive = await archiveTakes(videos.map((video) => video.words!.takeKey), PATHS.ttsCache, takesDir, `takes-${dayFolderName(day.day)}-${language}`, options.now(), run);
          if (archive !== null) log(`Voice takes saved to ${archive}.`);
        }

        const lessonDir = await renderLesson(run, day, language, log);
        if (lessonDir === null) warn(`the long video (${LANGUAGE_NAMES[language]}) failed. It costs nothing to make: run Record day again.`);
        const folder = path.join(delivery, deliveryFolderName(settings, day, language));
        const captions = outbox.captions.find((file) => file.name === captionsFileName(language))?.bytes ?? null;
        delivered.push(...deliverLanguage({folder, day, language, storyboards, lesson: lessonDir === null ? null : {dir: lessonDir}, captions, config}));
        log(`Delivered ${folder}`);

        const rows: ManualPost[] = storyboards.map(({topic, storyboard, episode}) => ({
          date: day.date,
          topicId: topic,
          language,
          episode: episode!,
          title: storyboard.youtube[language]!.title,
          format: 'short3',
          spokenSha256: videos.find((video) => video.topic === topic)!.words!.spokenSha256,
        }));
        // Rows of this day's own date, also for words handed over before: the ledger then shows the day as made.
        const addedPosts = appendManualPosts(rows);
        const voice = measuredVoices()[language];
        let addedTakes = 0;
        if (day.day <= MEASURED_DAYS && voice !== undefined) {
          const takes: TakeRow[] = storyboards.map(({topic, storyboard}) => takeRow(storyboard, language, videos.find((video) => video.topic === topic)!.words!, frames.get(topic)!, voice));
          addedTakes = appendTakeRows(takes).length;
        }
        const pinned = pinnedTestsNote(day.day, addedPosts, addedTakes);
        if (pinned !== null) warn(pinned);
        writeRecorded(options, day, language, videos, folder, delivered.find((video) => video.language === language && video.kind === 'long')?.title ?? null);
        pushed = (await commitAndPush({run, branch, files: [...outbox.files.map((file) => file.path), ...LEDGER_FILES], message: `Record day ${day.day} (${LANGUAGE_NAMES[language]}): ${day.title}`, confirm: options.confirm, log})) && pushed;
        if (options.publishDesk !== null && fs.existsSync(options.publishDesk)) fs.writeFileSync(path.join(options.publishDesk, 'today.md'), publishDeskNote(day, delivered));
      }
      log(`\nDay ${day.day} is delivered. Upload each video by hand in YouTube Studio; check each one with the publish desk before you click Publish.`);
      return {status: 'done', plan, delivered, pushed, warnings};
    } finally {
      if (delivered.length === 0) undo();
    }
  } finally {
    release();
  }
}
