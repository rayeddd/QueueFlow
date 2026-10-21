import { Suspense } from "react";
import ActivityClient from "./ActivityClient";

export const metadata = {
  title: "My Activity — QueueFlow",
  description: "Track your active queue tickets, upcoming appointments, and service history.",
};

export default function ActivityPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">
          <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        </div>
      }
    >
      <ActivityClient />
    </Suspense>
  );
}
