import { Suspense } from "react";
import HostHubClient from "./HostHubClient";

export const metadata = {
  title: "Host Hub — QueueFlow",
  description: "Manage your live queue events, view real-time queues, and call attendees.",
};

export default function HostHubPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">
          <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        </div>
      }
    >
      <HostHubClient />
    </Suspense>
  );
}
