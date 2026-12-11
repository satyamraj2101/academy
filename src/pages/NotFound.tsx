import React, { useState } from 'react';
import { interactiveServices } from '../data/services';
import { Helmet } from 'react-helmet-async';
import { motion, AnimatePresence, useScroll, useMotionValueEvent } from 'motion/react';
import { ActivePage, FAQItem, ServiceItem, PlatformItem } from '../types';
import { translations, serviceItems, platformItems, faqItems, integrationsData } from '../data/translations';
import { HapticButton, playPremiumHapticSound } from '../components/HapticButton';
import { EnquiryForm } from '../components/EnquiryForm';
import { AssessmentTool } from '../components/AssessmentTool';
import { SubscribeForm } from '../components/SubscribeForm';
import {
  Rocket,
  Zap,
  Cable,
  Headphones,
  Users,
  Award,
  Briefcase,
  Sparkles,
  ArrowRight,
  TrendingUp,
  BrainCircuit,
  Globe,
  DollarSign,
  ShieldCheck,
  Search,
  CheckCircle,
  HelpCircle,
  CloudSun,
  Terminal,
  Clock,
  Layers,
  FileCheck2,
  Calendar,
  Layers2,
  ChevronDown,
  BookOpen,
  AlertTriangle,
  Lightbulb,
  RefreshCw,
  Play,
  Pause,
  GraduationCap,
  Star,
  Server,
  CheckCircle2,
  CreditCard,
  Mail,
  Shield,
  Lock,
  Link,
  Cpu,
  Combine,
  MessageSquare,
  Activity,
  Bell,
  PhoneCall,
  Video,
  FileText,
  Settings,
  Home,
  BarChart3
} from 'lucide-react';
import { SelectedProps, getIconComponent, PremiumHero, CertifiedPartnerBanner, BottomCTA } from './shared';
import { Button } from '../components/Button';

import { useNavigate } from 'react-router-dom';

/* ==========================================================================
   404 — NOT FOUND (replaces the old silent homepage catch-all, which served
   soft-404s at every unknown URL)
   ========================================================================== */
export const NotFoundComponent: React.FC<Partial<SelectedProps>> = ({ onNavigate }) => {
  const navigate = useNavigate();
  
  const handleNavigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else {
      // In the academy app, map these to actual routes
      const routeMap: Record<string, string> = {
        'home': '/',
        'services': '/courses',
        'contact': '/help'
      };
      navigate(routeMap[path] || '/');
    }
  };

  return (
    <div className="w-full flex flex-col items-center justify-center min-h-[70vh] px-6 pt-[120px] pb-16 text-center">
      <Helmet>
        <title>Page not found | SpotCLM Academy</title>
        <meta name="robots" content="noindex" />
      </Helmet>

      <p className="font-mono text-sm text-slate-500">404</p>
      <h1 className="mt-3 text-3xl md:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white">
        We can't find that page
      </h1>
      <p className="mt-3 max-w-md text-base text-slate-600 dark:text-slate-400 leading-relaxed">
        The link may be out of date, or the address may have a typo. These will get you back on track.
      </p>

      <div className="mt-8 flex flex-col sm:flex-row gap-3">
        <HapticButton onClick={() => handleNavigate('services')} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-indigo-600 px-6 text-sm font-medium text-white transition-colors hover:bg-indigo-700">
          <Search className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" /> Browse courses
        </HapticButton>
        <HapticButton onClick={() => handleNavigate('home')} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border border-slate-300 bg-white px-6 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800">
          <Home className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" /> Go to the home page
        </HapticButton>
      </div>

      <button
        onClick={() => handleNavigate('contact')}
        className="mt-8 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <Mail className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" /> Followed a link here? Let us know <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
};
