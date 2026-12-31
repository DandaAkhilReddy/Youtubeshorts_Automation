/**
 * fake_recorder.mts: the recorder with a voice service that is a fake, for test_voice.py. No network, no credits.
 * The first request breaks in the middle, like a lost connection; the second gives a take with a tone for every word.
 * It prints one line of JSON: how often something was sent, which requests are still open, how the second try was refused.
 */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {takeCacheKey} from '../../../src/tts/cache';
import type {VoiceService} from '../../../src/tts/narrate';
import {record, TAKES} from '../record_voice.mts';
import {CONFIG} from '../where.mjs';

const folder = process.argv[2]!;
CONFIG.voices = {en: 'fake-voice'};
let sent = 0;
let broken = true;
const service: Partial<VoiceService> = {
  creditStatus: async () => ({tier: 'test', used: 0, limit: 1e6, remaining: 1e6}),
  synthesize: async (request, cache) => {
    sent++;
    if (broken) throw new Error('the line broke');
    const letters = Array.from(request.text);
    const starts = letters.map((_, i) => 0.2 + i / 16);
    const seconds = starts.at(-1)! + 0.5;
    const dir = path.join(cache, takeCacheKey(request));
    fs.mkdirSync(dir, {recursive: true});
    const audioFile = path.join(dir, 'take.mp3');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=220:duration=${seconds}`,
      '-ar',
      '44100',
      audioFile,
    ]);
    const alignment = {characters: letters, starts, ends: starts.map((x) => x + 1 / 16)};
    fs.writeFileSync(path.join(dir, 'alignment.json'), JSON.stringify(alignment));
    return {audioFile, alignment, creditsCharged: letters.length, requestId: null, cached: false};
  },
};
const open = (): string[] => (fs.existsSync(path.join(TAKES, 'open')) ? fs.readdirSync(path.join(TAKES, 'open')) : []);
const tried = async (withoutLast = false): Promise<string> =>
  record(folder, 'en', true, service, withoutLast).then(
    () => '',
    (e: Error) => e.message,
  );

await tried();
if (open().length !== 1) throw new Error('the broken request was not noted');
const refused = await tried();
if ((await tried(true)) !== refused) throw new Error('the finished last sentence made it forget the paid take');
broken = false;
fs.rmSync(path.join(TAKES, 'open', open()[0]!));
const problem = (await tried()) || (await tried()); // the second time from the kept take
if (problem) throw new Error(problem);
console.log(JSON.stringify({sent, open: open(), refused}));
