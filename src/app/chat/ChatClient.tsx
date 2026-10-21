"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, Sparkles, Send, Bot, User, Compass } from "lucide-react";
import { motion } from "framer-motion";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";

interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
}

export default function ChatClient() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const list: ChatMessage[] = [];
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    if (initialQuery) {
      list.push({
        id: "msg-user-1",
        sender: "user",
        text: initialQuery,
        timestamp: now,
      });
      list.push({
        id: "msg-asst-1",
        sender: "assistant",
        text: "Hello! I am QueueFlow's AI Assistant. Full conversational intelligence—including live wait estimates, event details, and queue queries—is planned for Phase 10 (REQ-23). In the meantime, you can explore live events and join queues directly from the home screen.",
        timestamp: now,
      });
    } else {
      list.push({
        id: "msg-asst-welcome",
        sender: "assistant",
        text: "Hello! I am QueueFlow's AI Assistant. How can I help you navigate queues or find events today? Note: full generative responses will be powered by server-side AI in Phase 10.",
        timestamp: now,
      });
    }

    return list;
  });

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;

    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const newMsgs: ChatMessage[] = [
      ...messages,
      {
        id: `msg-user-${Date.now()}`,
        sender: "user",
        text: trimmed,
        timestamp: now,
      },
      {
        id: `msg-asst-${Date.now() + 1}`,
        sender: "assistant",
        text: "Thank you for your question! Full AI query answering against live event data will be connected in Phase 10. Please check active event pages for real-time queue depth and schedules.",
        timestamp: now,
      },
    ];

    setMessages(newMsgs);
    setInput("");
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/2 -left-40 w-[400px] h-[400px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-2xl mx-auto px-4 h-14 sm:h-16 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-400 hover:text-white transition-colors group py-2 pr-2"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1 text-slate-400" />
            <span>Home</span>
          </Link>

          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="text-left">
              <h1 className="text-sm font-bold text-white flex items-center gap-1.5 leading-tight">
                AI Assistant
                <span className="text-[10px] font-semibold text-cyan-400/90 bg-cyan-500/10 px-1.5 py-0.2 rounded border border-cyan-500/20">
                  Shell
                </span>
              </h1>
              <p className="text-[10px] text-slate-400">QueueFlow Intelligence</p>
            </div>
          </div>

          <QueueFlowLogo variant="icon" size="sm" />
        </div>
      </header>

      {/* Messages Scroll Area */}
      <main className="relative z-10 flex-1 max-w-2xl mx-auto w-full px-4 py-6 flex flex-col gap-4 overflow-y-auto pb-32">
        {messages.map((msg) => (
          <motion.div
            key={msg.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={`flex gap-3 max-w-[88%] sm:max-w-[80%] ${
              msg.sender === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
            }`}
          >
            {/* Avatar */}
            <div
              className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                msg.sender === "user"
                  ? "bg-gradient-to-tr from-cyan-600 to-indigo-600 text-white shadow-md shadow-cyan-900/30"
                  : "bg-[#131127] border border-white/10 text-cyan-400"
              }`}
            >
              {msg.sender === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>

            {/* Message Bubble */}
            <div
              className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed ${
                msg.sender === "user"
                  ? "bg-cyan-600/90 text-white rounded-tr-sm shadow-lg shadow-cyan-950/20"
                  : "bg-[#131127]/90 border border-white/10 text-slate-200 rounded-tl-sm shadow-md"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              <span
                className={`block text-[10px] mt-1.5 font-mono ${
                  msg.sender === "user" ? "text-cyan-200/80 text-right" : "text-slate-400"
                }`}
              >
                {msg.timestamp}
              </span>
            </div>
          </motion.div>
        ))}

        {/* Action Link for Quick Return */}
        <div className="pt-4 flex justify-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-all shadow-sm"
          >
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Browse Active Queues on Home</span>
          </Link>
        </div>
      </main>

      {/* Input Form at Bottom */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 bg-[#131127]/95 backdrop-blur-xl border-t border-white/10 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 px-4 shadow-2xl">
        <form onSubmit={handleSend} className="max-w-2xl mx-auto flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type your question..."
            aria-label="Type message to AI assistant"
            className="flex-1 bg-[#0B0A1A] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 transition-all min-h-[44px]"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.95 }}
            disabled={!input.trim()}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all shadow-md shadow-cyan-900/30 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </motion.button>
        </form>
      </footer>
    </div>
  );
}
