import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAcademy } from '../../academy/context';
import { academyAPI } from '../../academy/api';
import { HapticButton } from '../../components/HapticButton';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { CertificateNameField, useCertificateName } from '../../components/CertificateNameConfirm';
import { Loader2, ArrowLeft, ShieldCheck, CheckCircle2, CreditCard } from 'lucide-react';
import { toast } from '../../lib/toast';

// Stripe Integration
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';

// Hardcoded for sandbox testing as approved by user
const stripePromise = loadStripe('pk_test_51QHu5rH2lB4ftrTm6P849Sbp6OfvWjnrbnk2WwKIwlqiDPRElbz6wr1uJEQ1daZzqxvX9S8o5GU3kXTKu8YoVAzl00FW8roxWT');

function StripeCheckoutForm({ orderId, providerOrderId, onSuccess }: { orderId: string, providerOrderId: string, onSuccess: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [processing, setProcessing] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;

    setProcessing(true);
    
    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      redirect: 'if_required',
    });

    if (error) {
      toast.error(error.message || 'Payment failed');
      setProcessing(false);
    } else if (paymentIntent && paymentIntent.status === 'succeeded') {
      try {
        const res = await fetch('/api/academy/payments/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ orderId, providerOrderId })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Payment verification failed');
        onSuccess();
      } catch (err: any) {
        toast.error(err.message);
        setProcessing(false);
      }
    } else {
      toast.error('Unexpected payment status: ' + (paymentIntent?.status || 'Unknown'));
      setProcessing(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mt-6">
      <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-control border border-slate-200 dark:border-slate-800 mb-6">
        <PaymentElement />
      </div>
      <HapticButton 
        disabled={!stripe || processing}
        className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-control font-medium text-lg shadow-raised flex items-center justify-center gap-2 transition-colors"
      >
        {processing ? <Loader2 className="w-6 h-6 animate-spin" /> : (
          <>
            <CreditCard className="w-5 h-5" />
            Pay Now
          </>
        )}
      </HapticButton>
    </form>
  );
}

export default function CheckoutPage() {
  const { id: courseId } = useParams();
  const navigate = useNavigate();
  const { user, loading: userLoading } = useAcademy();

  const [course, setCourse] = useState<any>(null);
  const certName = useCertificateName(!!(user && course?.has_certification));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [couponCode, setCouponCode] = useState('');
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);
  
  const [checkoutSession, setCheckoutSession] = useState<{ clientSecret: string, orderId: string, providerOrderId: string } | null>(null);

  const [currency, setCurrency] = useState<'USD' | 'INR'>('USD');
  const [useCredits, setUseCredits] = useState(false);
  const provider = currency === 'INR' ? 'razorpay' : 'stripe';

  // Wallet credits are earned in INR paise and there's no FX conversion path
  // for a USD checkout, so the option only appears for INR purchases.
  const creditsAvailableCents = user?.creditBalance || 0;
  const creditsToApplyCents = currency === 'INR' && useCredits && course
    ? Math.min(creditsAvailableCents, course.price_inr)
    : 0;

  useEffect(() => {
    if (userLoading || !courseId) return;
    fetchCourseData();
  }, [courseId, userLoading]);

  // If currency changes, reset checkout session
  useEffect(() => {
    setCheckoutSession(null);
  }, [currency]);

  const fetchCourseData = async () => {
    try {
      setLoading(true);
      const res = await academyAPI.courses.get(courseId!);
      setCourse(res.course);
      
      if (res.enrollment) {
        navigate(`/courses/${courseId}`);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load course details');
    } finally {
      setLoading(false);
    }
  };

  const goToCourse = async () => {
    try {
      const startRes = await academyAPI.courses.start(courseId!);
      if (startRes?.lessonId) {
        navigate(`/course-player/${courseId}/lesson/${startRes.lessonId}`);
        return;
      }
    } catch {
      // fall through
    }
    navigate(`/courses/${courseId}`);
  };

  const handleCheckout = async () => {
    // the name printed on the certificate is confirmed before payment, for a course that offers one
    if (!(await certName.confirm())) return;
    try {
      setProcessing(true);

      const res = await fetch('/api/academy/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          courseId,
          provider,
          couponCode: couponCode || undefined,
          currency,
          useCreditsCents: creditsToApplyCents,
        })
      });

      const orderData = await res.json();

      if (!res.ok) {
        throw new Error(orderData.error || 'Failed to initiate checkout');
      }

      if (orderData.free) {
        setSuccess(true);
        toast.success('You are enrolled');
        setTimeout(goToCourse, 2000);
        return;
      }

      if (provider === 'stripe') {
        if (!orderData.clientSecret || orderData.clientSecret.startsWith('mock')) {
          toast.error('Stripe is not configured on the backend');
          setProcessing(false);
          return;
        }
        setCheckoutSession({
          clientSecret: orderData.clientSecret,
          orderId: orderData.orderId,
          providerOrderId: orderData.providerOrderId
        });
        setProcessing(false);
      } else if (provider === 'razorpay') {
        const loadingToastId = toast.loading('Simulating Razorpay checkout for INR...');
        await verifyPayment(orderData.orderId, orderData.providerOrderId, 'mock_signature', 'mock_payment_id', loadingToastId);
      }

    } catch (err: any) {
      toast.error(err.message || 'Checkout failed');
      setProcessing(false);
    }
  };

  const verifyPayment = async (orderId: string, providerOrderId: string, providerSignature: string, razorpayPaymentId: string, loadingToastId?: string | number) => {
    try {
      const res = await fetch('/api/academy/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          orderId,
          providerOrderId,
          providerSignature,
          razorpayPaymentId
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment verification failed');

      toast.dismiss(loadingToastId);
      setSuccess(true);
      toast.success('Payment received');
      setTimeout(goToCourse, 2000);
    } catch (err: any) {
      toast.dismiss(loadingToastId);
      toast.error(err.message);
    }
  };

  if (loading || userLoading) return <div className="min-h-screen pt-32 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-slate-500" /></div>;
  if (error || !course) return <div className="min-h-screen pt-32 text-center"><p className="text-red-500 font-medium">{error}</p></div>;

  // Prices are stored in cents (USD) and paise (INR). Dollars show cents only when there are some; rupees use Indian grouping.
  const money = (minor: number, cur: 'USD' | 'INR') => cur === 'USD'
    ? (minor / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: minor % 100 ? 2 : 0 })
    : (minor / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const priceFormatted = currency === 'USD' ? money(course.price_usd, 'USD') : money(course.price_inr, 'INR');

  if (success) {
    return (
      <div className="min-h-screen pt-32 bg-slate-50 dark:bg-slate-950 flex justify-center items-start">
        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 rounded-card p-12 text-center shadow-floating max-w-md w-full">
          <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-2">You're enrolled in {course.title}</h2>
          <p className="text-slate-600 dark:text-slate-400 mb-8">Taking you to the first lesson now…</p>
          <Loader2 className="w-6 h-6 animate-spin text-slate-500 mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <div className="pt-24 pb-16 min-h-screen bg-slate-50 dark:bg-slate-950">
      <Helmet>
        <title>Complete your enrollment | SpotCLM Academy</title>
      </Helmet>

      <div className="max-w-4xl mx-auto px-6">
        <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-indigo-600 transition-colors mb-8">
          <ArrowLeft className="w-4 h-4" /> Back to the course
        </button>
        
        <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-2 gap-8 md:gap-12">
          
          {/* Order summary */}
          <div>
            <h1 className="text-3xl font-semibold text-slate-900 dark:text-white mb-6">Complete your enrollment</h1>
            
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-card p-6 shadow-sm mb-6">
              <div className="flex gap-4">
                <div className="w-24 h-24 bg-slate-100 dark:bg-slate-800 rounded-lg shrink-0 overflow-hidden">
                  <CourseThumbnail imageUrl={course.image_url} title={course.title} category={course.category} />
                </div>
                <div className="flex-1">
                  <h3 className="font-medium text-slate-900 dark:text-white line-clamp-2 leading-tight mb-2">{course.title}</h3>
                  <p className="text-sm text-slate-500 line-clamp-1">{course.description}</p>
                </div>
              </div>
              
              <div className="mt-8 border-t border-slate-100 dark:border-slate-800 pt-6">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-slate-600 dark:text-slate-400">Price</span>
                  <span className="font-medium text-slate-900 dark:text-white">{priceFormatted}</span>
                </div>
                {creditsToApplyCents > 0 && (
                  <div className="flex justify-between items-center mb-3 text-emerald-600 dark:text-emerald-400">
                    <span>Wallet credit</span>
                    <span className="font-medium">−{money(creditsToApplyCents, 'INR')}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-lg font-semibold mt-6">
                  <span className="text-slate-900 dark:text-white">Total</span>
                  <span className="tabular text-slate-900 dark:text-white">
                    {currency === 'INR' ? money(course.price_inr - creditsToApplyCents, 'INR') : priceFormatted}
                  </span>
                </div>
              </div>
            </div>

            {currency === 'INR' && creditsAvailableCents > 0 && (
              <label className="flex items-center gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-card p-4 shadow-sm mb-6 cursor-pointer">
                <input type="checkbox" checked={useCredits} onChange={e => setUseCredits(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Use my wallet balance ({money(creditsAvailableCents, 'INR')} available)
                </span>
              </label>
            )}

            <div className="flex items-center gap-2 text-sm text-slate-500">
              <ShieldCheck className="w-5 h-5 text-slate-500" />
              <span>30-day money-back guarantee</span>
            </div>
          </div>

          {/* Payment details */}
          <div>
            <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-6">Payment details</h2>
            
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-card p-6 shadow-sm">
              
              {!checkoutSession ? (
                <>
                  <div className="mb-6">
                    <label className="block text-xs font-medium text-slate-400 mb-3">Currency</label>
                    <div className="flex bg-slate-100 dark:bg-slate-800/50 rounded-lg p-1">
                      <button 
                        onClick={() => setCurrency('USD')}
                        className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${currency === 'USD' ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                      >
                        USD ($)
                      </button>
                      <button 
                        onClick={() => setCurrency('INR')}
                        className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${currency === 'INR' ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                      >
                        INR (₹)
                      </button>
                    </div>
                  </div>

                  <div className="mb-8">
                    <label className="block text-xs font-medium text-slate-400 mb-2">Coupon code (optional)</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value)}
                        placeholder="Enter code"
                        className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-control px-4 py-2.5 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        disabled
                        title="Coupon is validated automatically when you complete checkout"
                        className="px-4 bg-slate-100 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 rounded-control font-medium text-sm cursor-not-allowed"
                      >
                        Apply
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 mt-1.5">Your code is checked and the discount applied when you complete checkout below.</p>
                  </div>

                  {course?.has_certification ? <CertificateNameField state={certName} /> : null}
                  <HapticButton 
                    onClick={handleCheckout}
                    disabled={processing || !certName.ready}
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-control font-medium text-lg shadow-raised flex items-center justify-center gap-2 transition-colors"
                  >
                    {processing ? <Loader2 className="w-6 h-6 animate-spin" /> : (
                      <>
                        <CreditCard className="w-5 h-5" />
                        Continue to payment
                      </>
                    )}
                  </HapticButton>
                  <p className="text-center text-xs text-slate-400 mt-4">
                    Payments are securely processed by {currency === 'USD' ? 'Stripe' : 'Razorpay'}.
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-medium text-slate-900 dark:text-white">Card details</h3>
                    <button 
                      onClick={() => setCheckoutSession(null)}
                      className="text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                  <Elements 
                    stripe={stripePromise} 
                    options={{ 
                      clientSecret: checkoutSession.clientSecret,
                      appearance: {
                        theme: 'flat',
                        variables: {
                          colorPrimary: '#0a255c',
                        }
                      }
                    }}
                  >
                    <StripeCheckoutForm 
                      orderId={checkoutSession.orderId}
                      providerOrderId={checkoutSession.providerOrderId}
                      onSuccess={() => {
                        setSuccess(true);
                        toast.success('Payment received');
                        setTimeout(goToCourse, 2000);
                      }}
                    />
                  </Elements>
                </>
              )}
            </div>
          </div>
          
        </div>
      </div>
    </div>
  );
}
