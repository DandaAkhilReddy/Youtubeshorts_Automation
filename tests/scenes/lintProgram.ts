/**
 * A program of the tests, run in a process of its own (tests/scenes/lintStay.test.ts): the layout lint `validate` runs,
 * on the version 2 storyboard in the file it is named, laid out on the stage low captions leave and played at the
 * whiteboard's tempo for a 3-minute Short. It writes what the lint says to standard output, as JSON.
 *
 * In a process of its own because what it is there to catch is a lint that never returns: its test holds it to a time
 * and fails, where a lint called in the test itself would take the whole run with it.
 */
import fs from 'node:fs';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {lintStoryboard} from '../../src/video/lint';
import {TEMPLATES} from '../../src/video/templates';
import {STAGE_LOW_CAPTIONS, tempoOf} from '../../src/video/theme';

const file = process.argv[2];
if (!file) throw new Error('Name the storyboard file to lint.');
const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
process.stdout.write(JSON.stringify(lintStoryboard(storyboard, {stage: STAGE_LOW_CAPTIONS, tempo: tempoOf(TEMPLATES.sketch, 'short3')})));
