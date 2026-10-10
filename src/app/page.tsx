import React from "react";
import Image from "next/image";
import { QueueFlowLogo, QueueFlowIcon } from "@/components/brand/QueueFlowLogo";

export default function Home() {
  return (
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -left-40 w-[500px] h-[500px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Navigation Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/60 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <QueueFlowLogo variant="full" size="md" showTagline />
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              Phase Nodes Logo
            </span>
          </div>
        </div>
      </header>

      {/* Main Hero & Brand Showcase */}
      <main className="relative z-10 flex-1 max-w-5xl mx-auto px-6 py-16 flex flex-col items-center text-center">
        {/* Core Logo Hero Presentation */}
        <div className="relative group mb-10">
          <div className="absolute -inset-6 bg-gradient-to-r from-cyan-500/20 via-indigo-500/20 to-cyan-500/20 rounded-3xl blur-2xl opacity-60 group-hover:opacity-100 transition duration-700" />
          <div className="relative p-10 rounded-3xl bg-[#131127]/80 border border-white/10 shadow-2xl backdrop-blur-xl flex flex-col items-center justify-center">
            <QueueFlowIcon size={160} className="drop-shadow-2xl transition-transform duration-500 group-hover:scale-105" />
            <div className="mt-8">
              <QueueFlowLogo variant="full" size="xl" showTagline />
            </div>
          </div>
        </div>

        {/* Tagline & Philosophy */}
        <div className="max-w-2xl space-y-4">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
            A queue should not feel like waiting.{" "}
            <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-cyan-200 bg-clip-text text-transparent">
              It should feel like progress.
            </span>
          </h1>
          <p className="text-slate-400 text-base sm:text-lg leading-relaxed">
            QueueFlow replaces idle waiting with transparent, forward-moving momentum.
            Powered by modern glassmorphic phase nodes that trace the journey from queue placement to fulfillment.
          </p>
        </div>

        {/* Brand System & Favicon Showcase Grid */}
        <div className="w-full mt-16 grid grid-cols-1 md:grid-cols-3 gap-6 text-left">
          {/* Card 1: Favicon in Tab Preview */}
          <div className="p-6 rounded-2xl bg-[#131127]/70 border border-white/10 flex flex-col justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                Favicon Implementation
              </span>
              <h3 className="text-lg font-semibold text-white mt-1">Browser Tab Preview</h3>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Scalable SVG & multi-res ICO favicon rendered at native tab dimensions.
              </p>
            </div>
            {/* Simulated Browser Tab */}
            <div className="rounded-xl overflow-hidden border border-white/10 bg-[#0B0A1A]">
              <div className="bg-[#1A1835] px-3 py-2 flex items-center gap-2 border-b border-white/5">
                <div className="flex items-center gap-1.5 mr-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
                  <div className="w-2.5 h-2.5 rounded-full bg-amber-500/70" />
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/70" />
                </div>
                {/* Active Tab */}
                <div className="flex items-center gap-2 px-3 py-1 bg-[#0B0A1A] rounded-lg text-xs text-slate-200 border border-white/5 shadow-sm max-w-[200px]">
                  <Image
                    src="/icon.svg"
                    alt="QueueFlow Favicon"
                    width={16}
                    height={16}
                    className="shrink-0"
                  />
                  <span className="truncate font-medium text-[11px]">QueueFlow — App</span>
                </div>
              </div>
              <div className="p-3 text-[11px] text-slate-400 flex items-center justify-between">
                <span>Active favicon: <code className="text-cyan-300">/icon.svg</code></span>
                <span className="text-emerald-400 font-medium">✓ Verified</span>
              </div>
            </div>
          </div>

          {/* Card 2: Phase Nodes Meaning */}
          <div className="p-6 rounded-2xl bg-[#131127]/70 border border-white/10 flex flex-col justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                Logo Concept
              </span>
              <h3 className="text-lg font-semibold text-white mt-1">The 3 Phase Nodes</h3>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Three diagonal superellipses mapping user progress in real-time.
              </p>
            </div>
            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center gap-3">
                <div className="w-4 h-4 rounded-md bg-[#DFE3F0]/80 shrink-0" />
                <div>
                  <span className="font-semibold text-slate-200">Node 1 (Queue):</span>{" "}
                  <span className="text-slate-400">The Past. Gentle indigo translucency.</span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center gap-3">
                <div className="w-4 h-4 rounded-md bg-gradient-to-tr from-[#526680] to-[#7EB4BE] shrink-0" />
                <div>
                  <span className="font-semibold text-slate-200">Node 2 (Transition):</span>{" "}
                  <span className="text-slate-400">The Present. Slate-to-cyan bridge.</span>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 flex items-center gap-3">
                <div className="w-4 h-4 rounded-md bg-[#84C8D3] shadow-[0_0_8px_rgba(6,182,212,0.6)] shrink-0" />
                <div>
                  <span className="font-semibold text-slate-200">Node 3 (Service):</span>{" "}
                  <span className="text-slate-400">The Future. Radiant cyan with soft glow.</span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 3: Asset Inventory */}
          <div className="p-6 rounded-2xl bg-[#131127]/70 border border-white/10 flex flex-col justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                Asset Inventory
              </span>
              <h3 className="text-lg font-semibold text-white mt-1">Ready for Production</h3>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                Generated formats for web, PWA, iOS, and vector embeds.
              </p>
            </div>
            <div className="space-y-1.5 text-xs text-slate-300 font-mono">
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Vector Favicon</span>
                <span className="text-cyan-300">/icon.svg</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Multi-res ICO</span>
                <span className="text-cyan-300">/favicon.ico</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>Apple Touch Icon</span>
                <span className="text-cyan-300">/apple-touch-icon.png</span>
              </div>
              <div className="flex justify-between py-1 border-b border-white/5">
                <span>PWA Icons (192, 512)</span>
                <span className="text-cyan-300">/icon-512.png</span>
              </div>
              <div className="flex justify-between py-1">
                <span>React Component</span>
                <span className="text-cyan-300">&lt;QueueFlowLogo /&gt;</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 w-full border-t border-white/5 py-8 text-center text-xs text-slate-500">
        QueueFlow — Intelligent Virtual Queuing &amp; Appointment Architecture
      </footer>
    </div>
  );
}
