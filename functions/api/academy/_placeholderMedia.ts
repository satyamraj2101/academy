// Placeholder media: the joke and sample videos that were pasted into lessons while a course was being built (Rick Astley, "Me at the zoo",
// sample clips), and media that is simply empty. A lesson with either is not published: the message says what is wrong and where, in plain words.
// Pure functions, no database. Used by the package checker (both builds) and by the lesson save in the authoring builds.

/** YouTube ids that are known placeholders. */
export const PLACEHOLDER_YOUTUBE_IDS: Record<string, string> = {
  dQw4w9WgXcQ: 'the "Never Gonna Give You Up" music video',
  jNQXAC9IVRw: 'the "Me at the zoo" clip',
  '9bZkp7q19f0': 'the "Gangnam Style" music video',
  YE7VzlLtp_s: 'a sample clip',
};
const PLACEHOLDER_HOSTS = /(?:^|\/\/|\.)(?:example\.(?:com|org|net)|sample-videos\.com|test-videos\.co\.uk|commondatastorage\.googleapis\.com\/gtv-videos-bucket|archive\.org\/download\/BigBuckBunny)/i;
const PLACEHOLDER_NAMES = /(?:big[_-]?buck[_-]?bunny|sintel|elephants?[_-]?dream|sample[_-]?video|placeholder|dummy|lorem|rickroll|never[_-]?gonna)/i;

/** The YouTube id in a link, if it is one. */
export function youtubeId(url: string): string | null {
  const m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(url);
  return m ? m[1] : null;
}

/** Why this address is a placeholder, or null when it looks like real media. */
export function placeholderReason(url: unknown): string | null {
  const u = String(url ?? '').trim();
  if (!u) return null;
  const id = youtubeId(u);
  if (id && PLACEHOLDER_YOUTUBE_IDS[id]) return `it links to ${PLACEHOLDER_YOUTUBE_IDS[id]}`;
  if (PLACEHOLDER_HOSTS.test(u) || PLACEHOLDER_NAMES.test(u.split('?')[0])) return 'it links to a sample or placeholder file';
  return null;
}

export interface LessonMedia {
  title?: string;
  content_type?: string | null;
  video_url?: string | null;
  content_body?: string | null;
  blocks?: { section_type?: string; content?: unknown }[];
}

/** Every problem with a lesson's media, each one a sentence an author can act on. Empty means the lesson may be published. */
export function mediaProblems(l: LessonMedia): string[] {
  const out: string[] = [];
  const title = String(l.title || 'This lesson');
  const bad = placeholderReason(l.video_url);
  if (bad) out.push(`"${title}" has a placeholder video: ${bad}. Replace it with the real video before publishing.`);
  if (String(l.content_type) === 'video' && !String(l.video_url ?? '').trim() && !(l.blocks || []).some(b => b.section_type === 'video' || b.section_type === 'interactive_video')) {
    out.push(`"${title}" is a video lesson with no video. Add the video, or change the lesson to text.`);
  }
  for (const b of l.blocks || []) {
    if (b.section_type !== 'video' && b.section_type !== 'interactive_video') continue;
    let src = '';
    try { const j = typeof b.content === 'string' ? JSON.parse(b.content) : b.content; src = String((j as any)?.src ?? (j as any)?.url ?? ''); } catch { src = typeof b.content === 'string' ? b.content : ''; }
    if (!src.trim()) out.push(`"${title}" has a video block with no video in it. Add the file or remove the block.`);
    else { const why = placeholderReason(src); if (why) out.push(`"${title}" has a placeholder video: ${why}. Replace it with the real video before publishing.`); }
  }
  // Embedded players pasted straight into the text
  const body = String(l.content_body ?? '');
  for (const m of body.matchAll(/https?:\/\/[^\s"'<>)]+/g)) { const why = placeholderReason(m[0]); if (why) { out.push(`"${title}" has a placeholder video in its text: ${why}.`); break; } }
  return [...new Set(out)];
}
