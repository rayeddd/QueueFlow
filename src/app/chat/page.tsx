import React, { Suspense } from "react";
import ChatClient from "./ChatClient";
import { Loader2 } from "lucide-react";

export const metadata = {
  title: "AI Assistant — QueueFlow",
  description: "QueueFlow intelligent queue and appointment assistant.",
};

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex flex-col items-center justify-center text-slate-400 gap-3">
          <Loader2 className="w-7 h-7 text-cyan-400 animate-spin" />
          <p className="text-sm">Loading AI Assistant...</p>
        </div>
      }
    >
      <ChatClient />
    </Suspense>
  );
}
