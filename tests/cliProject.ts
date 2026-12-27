/**
 * Loaded before src/cli.ts when tests/cli.test.ts runs the command line (node --import): points PATHS at the scratch
 * project YTS_TEST_PROJECT names, as scratchProject() does inside a test, so that the command reads and writes that
 * project's config, content and output, and never the repository's.
 */
import {PATHS, projectPaths} from '../src/pipeline/paths';

const root = process.env.YTS_TEST_PROJECT;
if (!root) throw new Error('YTS_TEST_PROJECT is not set: name the scratch project the command line is to work in.');
Object.assign(PATHS, projectPaths(root));
