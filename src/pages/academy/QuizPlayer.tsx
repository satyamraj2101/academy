import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2 } from 'lucide-react';
import { useAcademy } from '../../academy/context';
import { QuizRunner } from '../../components/quiz/QuizRunner';

// The stand-alone quiz page (a direct link, or a quiz opened from the course page). Inside a lesson the same QuizRunner opens in the player itself.
// Auth is enforced by <ProtectedRoute> at the route level (App.tsx).
export function QuizPlayerComponent() {
  const { id: quizId } = useParams();
  const navigate = useNavigate();
  const { loading: userLoading } = useAcademy();

  if (userLoading || !quizId) return <div className="flex min-h-screen justify-center pt-32"><Loader2 className="h-8 w-8 animate-spin text-slate-500" /></div>;
  return (
    <div className="min-h-screen bg-slate-50 pb-16 pt-24 dark:bg-slate-950">
      <Helmet><title>Quiz | SpotCLM Academy</title></Helmet>
      <div className="page-frame">
        <QuizRunner quizId={quizId} onBack={() => navigate(-1)} onReturn={quiz => navigate(`/courses/${quiz.course_id}`)} />
      </div>
    </div>
  );
}
