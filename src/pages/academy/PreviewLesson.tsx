import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2 } from 'lucide-react';
import { InteractiveVideoPlayer } from '../../components/video/InteractiveVideoPlayer';
import { parseContent } from '../../lib/interactiveVideo';
import { VideoButtonList } from '../../components/video/VideoButtons';
import { MarkdownSection, VideoSection } from './LessonSectionBlocks';
import { formatPrice } from '../../components/CourseCard';

interface Section { id: string; section_type: string; content: string }
interface Preview { lesson: { id: string; title: string; video_url?: string | null; sections: Section[] }; course: { id: string; title: string; price_usd: number; price_inr: number; enroll_url: string } }

const price = (c: Preview['course']) => (c.price_inr > 0 ? `₹${c.price_inr.toLocaleString('en-IN')}` : c.price_usd > 0 ? formatPrice(c.price_usd) : 'Free');

/** One free preview lesson, open to anyone (A8): its text and video, and a call to enroll with the course price (A9). Nothing is saved for the visitor. */
export function PreviewLessonComponent() {
  const { lessonId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null); setError('');
    fetch(`/api/academy/preview/lessons/${encodeURIComponent(lessonId || '')}`, { credentials: 'omit' })
      .then(async r => { const j: any = await r.json().catch(() => ({})); if (!live) return; if (r.ok) setData(j as Preview); else setError(r.status === 429 ? String(j.error || 'Too many previews opened. Try again later.') : 'This lesson is not a free preview.'); })
      .catch(() => live && setError('The preview could not be loaded. Check your connection and try again.'));
    return () => { live = false; };
  }, [lessonId]);
  const sections = useMemo(() => data?.lesson.sections || [], [data]);

  if (error) return (
    <div className="max-w-2xl mx-auto px-4 py-24 text-center space-y-4">
      <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{error}</h1>
      <Link to="/courses" className="text-indigo-600 dark:text-indigo-400 underline">See all courses</Link>
    </div>
  );
  if (!data) return <div className="flex items-center justify-center py-32"><Loader2 className="w-6 h-6 animate-spin text-slate-500" aria-label="Loading the preview" /></div>;
  const { course, lesson } = data;
  const enroll = (
    <div className="rounded-card border border-slate-200 dark:border-slate-800 p-5 space-y-3 bg-white dark:bg-slate-900">
      <p className="text-sm text-slate-600 dark:text-slate-400">You are watching a free preview of</p>
      <p className="font-medium text-slate-900 dark:text-white">{course.title}</p>
      <p className="text-2xl font-semibold text-slate-900 dark:text-white">{price(course)}</p>
      <button type="button" onClick={() => navigate(course.enroll_url)} className="w-full min-h-[44px] rounded-control bg-indigo-600 hover:bg-indigo-700 text-white font-medium">{course.price_usd > 0 || course.price_inr > 0 ? 'Enroll in the full course' : 'Enroll for free'}</button>
    </div>
  );
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 grid lg:grid-cols-[1fr_20rem] gap-8">
      <Helmet><title>{`${lesson.title} (free preview) | ${course.title}`}</title><meta name="robots" content="noindex" /></Helmet>
      <article className="space-y-6 min-w-0">
        <header>
          <p className="text-sm text-indigo-700 dark:text-indigo-400 font-medium">Free preview</p>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{lesson.title}</h1>
        </header>
        {/* a lesson whose video is its own address (no video block) still shows it: the publish check counts that address as the preview's video */}
        {lesson.video_url && !sections.some(s => s.section_type === 'interactive_video' || s.section_type === 'video') && <VideoSection content={lesson.video_url} />}
        {sections.map(s => {
          if (s.section_type === 'interactive_video') {
            const parsed = parseContent(s.content);
            return parsed ? <div key={s.id}><InteractiveVideoPlayer content={parsed} lessonId={lesson.id} initial={null} tracking={false} onSave={async () => undefined} enrolled={false} enrollUrl={course.enroll_url} /><VideoButtonList buttons={parsed.buttons} enrolled={false} enrollUrl={course.enroll_url} /></div> : null;
          }
          if (s.section_type === 'video') return <VideoSection key={s.id} content={s.content} />;
          if (s.section_type === 'summary') return null; // X13: the summary download is for enrolled learners, under the lesson text
          return <MarkdownSection key={s.id} content={s.content} />;
        })}
        <div className="lg:hidden">{enroll}</div>
      </article>
      <aside className="hidden lg:block"><div className="sticky top-24">{enroll}</div></aside>
    </div>
  );
}
