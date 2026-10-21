"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, ArrowRight } from "lucide-react";
import { motion } from "framer-motion";

interface AiChatEntryBarProps {
  className?: string;
  placeholder?: string;
}

export function AiChatEntryBar({
  className = "",
  placeholder = "Ask QueueFlow anything... (e.g. Is the clinic line long?)",
}: AiChatEntryBarProps) {
  const [query, setQuery] = useState("");
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/chat?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/chat");
    }
  };

  const handleSuggestion = (promptText: string) => {
    router.push(`/chat?q=${encodeURIComponent(promptText)}`);
  };

  return (
    <div className={`w-full flex flex-col gap-2.5 ${className}`}>
      {/* AI Search Entry Bar */}
      <form onSubmit={handleSubmit} className="w-full relative group">
        {/* Ambient border glow */}
        <div className="absolute -inset-0.5 bg-gradient-to-r from-cyan-500/30 via-indigo-500/30 to-cyan-500/30 rounded-2xl blur-sm opacity-60 group-hover:opacity-100 transition duration-500 pointer-events-none" />

        <div className="relative flex items-center gap-2.5 bg-[#131127]/90 backdrop-blur-xl border border-white/10 group-focus-within:border-cyan-500/50 rounded-2xl pl-3.5 pr-2 py-2 sm:py-2.5 shadow-xl transition-all">
          {/* Sparkles AI Icon */}
          <div className="flex items-center gap-1.5 shrink-0 text-cyan-400 pl-0.5">
            <Sparkles className="w-5 h-5 text-cyan-400 drop-shadow-[0_0_8px_rgba(6,182,212,0.6)]" />
            <span className="hidden sm:inline-block text-[11px] font-bold uppercase tracking-wider text-cyan-400/90 bg-cyan-500/10 px-2 py-0.5 rounded-full border border-cyan-500/20">
              AI
            </span>
          </div>

          {/* Prompt Input */}
          <input
            id="ai-entry-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label="Ask QueueFlow AI Assistant"
            className="flex-1 min-w-0 bg-transparent text-white placeholder-slate-400 text-sm sm:text-base focus:outline-none py-1"
          />

          {/* Action Button (min 44x44px touch target) */}
          <motion.button
            type="submit"
            whileTap={{ scale: 0.95 }}
            aria-label="Submit query to AI Assistant"
            className="shrink-0 min-w-[44px] min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white flex items-center justify-center transition-all shadow-md shadow-cyan-950/30 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4 text-white" />
          </motion.button>
        </div>
      </form>

      {/* Suggested Quick Prompts */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-[11px] text-slate-400">
        <span className="shrink-0 text-slate-500 font-medium pl-1">Try:</span>
        <button
          type="button"
          onClick={() => handleSuggestion("What queues are active right now?")}
          className="shrink-0 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] active:bg-cyan-500/20 border border-white/5 hover:border-cyan-500/30 text-slate-300 hover:text-white transition-all cursor-pointer"
        >
          Active queues
        </button>
        <button
          type="button"
          onClick={() => handleSuggestion("How long is the average wait today?")}
          className="shrink-0 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] active:bg-cyan-500/20 border border-white/5 hover:border-cyan-500/30 text-slate-300 hover:text-white transition-all cursor-pointer"
        >
          Average wait time
        </button>
        <button
          type="button"
          onClick={() => handleSuggestion("How do I book an appointment?")}
          className="shrink-0 px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.08] active:bg-cyan-500/20 border border-white/5 hover:border-cyan-500/30 text-slate-300 hover:text-white transition-all cursor-pointer"
        >
          Appointments
        </button>
      </div>
    </div>
  );
}
