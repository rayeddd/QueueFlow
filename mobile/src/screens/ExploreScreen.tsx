import type { FC } from 'react';
import { Sparkles, Building2, Clock, Users } from 'lucide-react';
import { BackendConnectivityCard } from '../components/BackendConnectivityCard';

export const ExploreScreen: FC = () => {
  return (
    <div className="space-y-6">
      {/* Hero Brand Section */}
      <section className="space-y-3">
        <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Next-Gen Queue Management</span>
        </div>

        <h2 className="text-2xl font-extrabold tracking-tight text-white leading-tight">
          Find it. Book it. <br />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-cyan-400 to-indigo-300">
            Skip the wait.
          </span>
        </h2>

        <p className="text-sm text-slate-400 leading-relaxed">
          Welcome to QueueFlow on Android. Track your live queue position, receive real-time proximity alerts, and manage event entries without waiting in physical lines.
        </p>
      </section>

      {/* Campus Services / Events Placeholder */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-200">Campus Services</h3>
          <span className="text-[11px] text-slate-500">Live Preview</span>
        </div>

        <div className="space-y-2.5">
          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start space-x-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center shrink-0 mt-0.5">
              <Building2 className="w-5 h-5 text-indigo-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-100 truncate">Academic Advising</h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Open
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">Drop-in course planning & degree evaluations</p>
              <div className="flex items-center space-x-3 mt-2 text-[11px] text-slate-500">
                <span className="flex items-center space-x-1">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>~12 min wait</span>
                </span>
                <span className="flex items-center space-x-1">
                  <Users className="w-3 h-3 text-slate-400" />
                  <span>4 waiting</span>
                </span>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/80 flex items-start space-x-3">
            <div className="w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0 mt-0.5">
              <Building2 className="w-5 h-5 text-cyan-400" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-100 truncate">Financial Aid Desk</h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  Open
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">Scholarships, grants, and billing questions</p>
              <div className="flex items-center space-x-3 mt-2 text-[11px] text-slate-500">
                <span className="flex items-center space-x-1">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>~5 min wait</span>
                </span>
                <span className="flex items-center space-x-1">
                  <Users className="w-3 h-3 text-slate-400" />
                  <span>1 waiting</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center italic pt-1">
          Join queue and event discovery will be connected to live backend data in future phases.
        </p>
      </section>

      {/* Live Backend & Auth Connectivity Section */}
      <BackendConnectivityCard />
    </div>
  );
};
