/**
 * The Akhilreddydanda office's command line (office/README.md).
 *
 *   npm run office -- next                 where the series stands (free, changes nothing)
 *   npm run office -- sync                 office clone: merge the branch into the office's local branch
 *   npm run office -- handoff --day N      office clone: checks, then the outbox the owner reads (records nothing)
 *   npm run office -- guard --day N        what recording the day would do (free, changes nothing)
 *   npm run office -- previews --day N     owner: copy the day's previews, checked, into a folder of your own (--into)
 *   npm run office -- record --day N       owner: Record day. SPENDS ElevenLabs credits, after asking
 *   npm run office -- ledger --day N       owner: add the records of videos rendered here (--write)
 *   npm run office -- recorder <who>       owner: who records from now on, cloud or computer
 *   npm run office -- seed                 office account: Munder Difflin's files and the Claude Code settings
 *
 * It never reads .env: the CLI it runs for recording (src/cli.ts) loads it itself.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import {Command, InvalidArgumentError} from 'commander';

const day = (value: string): number => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new InvalidArgumentError('a day of the series: 1, 2, 3 ...');
  return number;
};

const languages = (value: string): Array<'en' | 'te'> => {
  const picked = value.split(',').map((part) => part.trim());
  if (picked.length === 0 || picked.some((part) => part !== 'en' && part !== 'te')) throw new InvalidArgumentError('en, te or en,te');
  return picked as Array<'en' | 'te'>;
};

const log = (line: string): void => console.log(line);

async function confirm(question: string): Promise<string> {
  const rl = readline.createInterface({input: process.stdin, output: process.stdout});
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

const program = new Command('office').description('The Akhilreddydanda office (office/README.md)');

program
  .command('next')
  .description('Show the next day to make, its storyboards and takes, the recorder switch, the handoff and what was recorded')
  .option('--day <n>', 'a given day instead', day)
  .option('--public <dir>', 'the shared folder (default %PUBLIC%\\Akhilreddydanda)')
  .option('--json', 'as JSON')
  .action(async (options: {day?: number; public?: string; json?: boolean}) => {
    const {officeStatus, formatStatus} = await import('../src/office/next');
    const {defaultPublicDir} = await import('../src/office/project');
    const status = officeStatus({now: new Date(), publicDir: options.public ?? defaultPublicDir(), ...(options.day !== undefined ? {day: options.day} : {})});
    log(options.json ? JSON.stringify(status, null, 2) : formatStatus(status));
  });

program
  .command('sync')
  .description("Office clone: merge the branch's new commits into the office's local branch. Never pushes")
  .action(async () => {
    const {syncOffice} = await import('../src/office/publish-branch');
    const {loadOfficeSettings} = await import('../src/office/project');
    const {runProcess} = await import('../src/office/run');
    const settings = loadOfficeSettings();
    await syncOffice({run: runProcess, branch: settings.branch, officeBranch: settings.officeBranch, log});
  });

program
  .command('handoff')
  .description('Office clone: check the day and put it in the shared outbox for the owner and Record day. Records nothing')
  .requiredOption('--day <n>', 'day of content/lessons.json', day)
  .option('--public <dir>', 'the shared folder (default %PUBLIC%\\Akhilreddydanda)')
  .option('--no-commit', 'do not commit the handed-off files on the office branch')
  .action(async (options: {day: number; public?: string; commit: boolean}) => {
    const {handOff} = await import('../src/office/handoff');
    const {defaultPublicDir} = await import('../src/office/project');
    const {runProcess} = await import('../src/office/run');
    await handOff({day: options.day, publicDir: options.public ?? defaultPublicDir(), commit: options.commit, run: runProcess, now: new Date(), log});
  });

program
  .command('guard')
  .description('What recording a day from this checkout would do: takes, what was handed over, the estimate. Changes nothing')
  .requiredOption('--day <n>', 'day of content/lessons.json', day)
  .option('--delivery <dir>', 'the delivery folder, to check for the day')
  .option('--language <codes>', 'en, te or en,te', languages)
  .action(async (options: {day: number; delivery?: string; language?: Array<'en' | 'te'>}) => {
    const {formatPlan, planRecording} = await import('../src/office/guard');
    const {loadOfficeSettings, loadRecorder, seriesDay} = await import('../src/office/project');
    const {loadConfig} = await import('../src/pipeline/config');
    const {loadManualPosts} = await import('../src/pipeline/topics');
    const settings = loadOfficeSettings();
    const plan = planRecording({day: seriesDay(options.day, settings), languages: options.language ?? settings.languages, settings, config: loadConfig(), posts: loadManualPosts(), deliveryRoot: options.delivery ?? null});
    log(`Recorder here: ${loadRecorder()}.`);
    log(formatPlan(plan));
    for (const reason of plan.confirmDay) log(`Made before: ${reason}`);
    if (plan.videos.some((video) => video.action === 'blocked')) process.exitCode = 1;
  });

program
  .command('previews')
  .description("Owner: copy the day's previews out of the outbox into a folder of your own, checked against the handoff")
  .requiredOption('--day <n>', 'day of content/lessons.json', day)
  .requiredOption('--into <dir>', 'a folder of your own for the copies')
  .option('--public <dir>', 'the shared folder (default %PUBLIC%\\Akhilreddydanda)')
  .action(async (options: {day: number; into: string; public?: string}) => {
    const {copyPreviews} = await import('../src/office/outbox');
    const {defaultPublicDir, seriesDay, loadOfficeSettings} = await import('../src/office/project');
    const files = copyPreviews(options.public ?? defaultPublicDir(), seriesDay(options.day, loadOfficeSettings()), path.resolve(options.into));
    log(files.length > 0 ? `Copied ${files.length} previews into ${path.resolve(options.into)}.` : `The handoff of day ${options.day} has no previews.`);
  });

program
  .command('record')
  .description('Record day (owner): from the outbox to the delivery folders and the records. SPENDS ElevenLabs credits after asking')
  .requiredOption('--day <n>', 'day of content/lessons.json', day)
  .option('--delivery <dir>', 'where the delivery folders go (OneDrive)')
  .option('--public <dir>', 'the shared folder (default %PUBLIC%\\Akhilreddydanda)')
  .option('--publish-desk <dir>', "the publish desk's folder, for today.md")
  .option('--language <codes>', 'en, te or en,te (default: both)', languages)
  .option('--dry-run', 'everything but recording, delivering and pushing')
  .action(async (options: {day: number; delivery?: string; public?: string; publishDesk?: string; language?: Array<'en' | 'te'>; dryRun?: boolean}) => {
    const {recordDay} = await import('../src/office/record');
    const {defaultPublicDir} = await import('../src/office/project');
    const {runProcess} = await import('../src/office/run');
    const result = await recordDay({
      day: options.day,
      publicDir: options.public ?? defaultPublicDir(),
      deliveryRoot: options.delivery ?? null,
      publishDesk: options.publishDesk ?? null,
      languages: options.language ?? null,
      dryRun: options.dryRun === true,
      run: runProcess,
      confirm,
      log,
      now: () => new Date(),
    });
    if (result.status === 'cancelled') {
      log('Cancelled: nothing was recorded.');
      process.exitCode = 2;
    }
  });

program
  .command('ledger')
  .description('Owner: the records of videos already rendered here for a day (manual posts). Shows them; --write appends them')
  .requiredOption('--day <n>', 'day of content/lessons.json', day)
  .option('--language <codes>', 'en, te or en,te', languages)
  .option('--write', 'append the rows that are not there')
  .action(async (options: {day: number; language?: Array<'en' | 'te'>; write?: boolean}) => {
    const {appendManualPosts} = await import('../src/office/ledger');
    const {loadOfficeSettings, seriesDay} = await import('../src/office/project');
    const {readShort3} = await import('../src/office/videos');
    const {outputPaths} = await import('../src/pipeline/paths');
    const {lessonEpisode, loadLessons} = await import('../src/pipeline/topics');
    const settings = loadOfficeSettings();
    const series = seriesDay(options.day, settings);
    const rows = series.topics.flatMap((topic) =>
      (options.language ?? settings.languages).flatMap((language) => {
        const report = outputPaths(topic, language, 'final', 'short3').report;
        const storyboard = readShort3(topic);
        if (storyboard === null || !fs.existsSync(report)) return [];
        const made = JSON.parse(fs.readFileSync(report, 'utf8')) as {spokenSha256?: string; verify?: {ok?: boolean}};
        if (made.spokenSha256 === undefined || made.verify?.ok !== true) return [];
        return [{date: series.date, topicId: topic, language, episode: lessonEpisode(loadLessons(), topic)!, title: storyboard.youtube[language]!.title, format: 'short3' as const, spokenSha256: made.spokenSha256}];
      }),
    );
    if (rows.length === 0) return log(`No verified 3-minute Short of day ${options.day} with its voice in out/.`);
    for (const row of rows) log(`${row.date} ${row.topicId} ${row.language} ${row.spokenSha256.slice(0, 12)} ${row.title}`);
    if (options.write) log(`Added ${appendManualPosts(rows).length} rows to content/manual-posts.json. Commit and push them.`);
    else log('Nothing written: add --write for videos you delivered.');
  });

program
  .command('recorder')
  .description('Owner: who records the voice from now on, cloud or computer. Commits and pushes content/recorder.json')
  .argument('<who>', 'cloud or computer')
  .action(async (who: string) => {
    const {recorderSchema, loadOfficeSettings} = await import('../src/office/project');
    const {setRecorder} = await import('../src/office/publish-branch');
    const {runProcess} = await import('../src/office/run');
    const mode = recorderSchema.shape.recorder.parse(who);
    const pushed = await setRecorder({run: runProcess, branch: loadOfficeSettings().branch, mode, confirm, log});
    if (!pushed) {
      log('The switch counts only once it is on GitHub, and it is not there. Run this again to switch.');
      process.exitCode = 2;
    }
  });

program
  .command('seed')
  .description("Office account: write Munder Difflin's office files and merge the Claude Code settings. Close the app first")
  .option('--office <dir>', "the app's office folder", path.join(os.homedir(), 'Akhilreddydanda', 'office'))
  .option('--channel <dir>', "the office's clone of the channel (default: this checkout)")
  .option('--app-config <file>', "Munder Difflin's config.json (default %APPDATA%\\munder-difflin\\config.json)")
  .option('--claude-settings <file>', 'Claude Code user settings', path.join(os.homedir(), '.claude', 'settings.json'))
  .option('--public <dir>', 'the shared folder (default %PUBLIC%\\Akhilreddydanda)')
  .action(async (options: {office: string; channel?: string; appConfig?: string; claudeSettings: string; public?: string}) => {
    const {seedOffice} = await import('../src/office/seed');
    const {defaultPublicDir} = await import('../src/office/project');
    const {PATHS} = await import('../src/pipeline/paths');
    const appData = process.env.APPDATA;
    const appConfig = options.appConfig ?? (appData ? path.join(appData, 'munder-difflin', 'config.json') : null);
    if (appConfig === null) throw new Error('No %APPDATA% here: pass --app-config <file>.');
    seedOffice({
      officeDir: path.resolve(options.office),
      channelDir: path.resolve(options.channel ?? PATHS.root),
      appConfig,
      claudeSettings: options.claudeSettings,
      publicDir: options.public ?? defaultPublicDir(),
      now: new Date(),
      log,
    });
  });

program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
