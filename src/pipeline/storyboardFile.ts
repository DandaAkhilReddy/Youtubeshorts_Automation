/**
 * Reading the storyboard of a topic from where its format keeps it, fully checked: what every run that makes or
 * previews a video starts from. Nothing here records a voice or talks to any service: the lesson
 * (src/pipeline/lesson.ts), which must never be able to, reads its storyboards here too.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_FORMAT, FORMATS, type FormatId} from '../core/format';
import type {Language} from '../core/languages';
import type {AnyStoryboard, Storyboard, StoryboardOf} from '../core/storyboard';
import {formatIssues} from '../core/validate';
import {inspectStoryboard, missingLanguagesNote, type InspectOptions} from './inspect';
import {PATHS, storyboardPath} from './paths';

export const sha256File = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export type LoadedStoryboard<S extends AnyStoryboard = Storyboard> = {
  storyboard: S;
  /** Validator and layout warnings, and a note when configured languages are missing. */
  warnings: string[];
  /** Configured languages the storyboard has no narration for. */
  missingLanguages: Language[];
  /** SHA-256 of the file as it was read. */
  sha256: string;
};

/**
 * Read and fully check a storyboard from content/storyboards, or the storyboard
 * of another format from where those are kept, when `options` names one
 * (content/shorts3 for the 3-minute Short).
 *
 * `languages` are the ones the channel publishes in; a storyboard that lacks
 * some of them loads, with a warning that says so. It is laid out on the
 * channel's stage unless `options` names the stage of a video drawn otherwise.
 */
export function loadStoryboard<F extends FormatId = 'short59'>(topicId: string, languages: readonly Language[], options: InspectOptions<F> = {}): LoadedStoryboard<StoryboardOf<F>> {
  const format: FormatId = options.format ?? DEFAULT_FORMAT;
  const file = storyboardPath(topicId, format);
  if (!fs.existsSync(file)) throw new Error(`No ${format === DEFAULT_FORMAT ? '' : `${FORMATS[format].name} `}storyboard for "${topicId}" at ${path.relative(PATHS.root, file)}`);
  return checkedStoryboard(fs.readFileSync(file), languages, options, topicId);
}

/**
 * Check the bytes of a storyboard file as `loadStoryboard` checks the file of a topic. With `topicId`, the file is
 * that topic's, and has to say so; without, it may be any storyboard of the format, such as a fixture.
 */
export function checkedStoryboard<F extends FormatId = 'short59'>(bytes: Buffer, languages: readonly Language[], options: InspectOptions<F> = {}, topicId?: string): LoadedStoryboard<StoryboardOf<F>> {
  const inspection = inspectStoryboard(JSON.parse(bytes.toString('utf8')), languages, options);
  if (!inspection.ok) throw new Error(`Storyboard${topicId !== undefined ? ` "${topicId}"` : ''} is invalid:\n${formatIssues(inspection.issues)}`);
  if (topicId !== undefined && inspection.storyboard.topicId !== topicId) {
    throw new Error(`Storyboard file ${topicId}.json declares topicId "${inspection.storyboard.topicId}"; they must match`);
  }
  const warnings = inspection.issues.map((issue) => `${issue.path}: ${issue.message}`);
  const missing = missingLanguagesNote(inspection.missingLanguages);
  if (missing !== null) warnings.push(missing);
  return {
    storyboard: inspection.storyboard,
    warnings,
    missingLanguages: inspection.missingLanguages,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  };
}
