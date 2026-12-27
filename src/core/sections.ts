/**
 * The sections of a 3-minute Short: the stretch of the video each of its parts is taught in.
 *
 * The header of the video names the part being taught, so it has to know, for any frame, which part that frame
 * belongs to. That is read here, once, from the scenes as they are resolved: a part has the video from the first
 * `teach` scene that names it until the next part's first, and the last part until the scene that follows its last
 * `teach` scene and is neither a `teach` nor the `subscribe` scene (the why scene, or the recap). The `subscribe` scene
 * interrupts a part for a few seconds and does not end it.
 *
 * Pure, and no Node APIs: it is bundled into the browser.
 */
import type {Part, SceneRole} from './storyboard';

/** A part of the video and the frames it is taught in: from its first frame up to, not including, `to`. */
export type Section = {part: string; number: number; title: string; from: number; to: number};

/** What of a resolved scene says which section it belongs to. */
export type SectionScene = {from: number; durationInFrames: number; role?: SceneRole; part?: string};

/**
 * The sections of a video, in the order of its parts. A part no `teach` scene names has none. A video without
 * parts (every 59-second Short) has no sections at all.
 */
export function sectionsOf(scenes: readonly SectionScene[], parts: readonly Part[] | undefined): Section[] {
  if (!parts || parts.length === 0) return [];
  const end = scenes.length > 0 ? scenes[scenes.length - 1]!.from + scenes[scenes.length - 1]!.durationInFrames : 0;
  const taught = parts.flatMap((part, index) => {
    const first = scenes.findIndex((scene) => scene.role === 'teach' && scene.part === part.id);
    return first < 0 ? [] : [{part: part.id, number: index + 1, title: part.title, first}];
  });
  return taught.map((entry, order) => {
    const next = taught[order + 1];
    // The last part is done when a scene that teaches nothing and is not the subscribe line follows its last scene.
    let last = entry.first;
    scenes.forEach((scene, index) => {
      if (index > entry.first && scene.role === 'teach' && scene.part === entry.part) last = index;
    });
    const closing = scenes.findIndex((scene, index) => index > last && scene.role !== 'teach' && scene.role !== 'subscribe');
    const to = next ? scenes[next.first]!.from : closing < 0 ? end : scenes[closing]!.from;
    return {part: entry.part, number: entry.number, title: entry.title, from: scenes[entry.first]!.from, to: Math.max(scenes[entry.first]!.from, to)};
  });
}

/**
 * What the header writes for a section: its part's title, and no number. The video never counts its parts, in words
 * or on the board (the template of 14 December 2026): the chapter line is a quiet label of where the story is.
 */
export const sectionTitle = (section: Pick<Section, 'title'>): string => section.title;
