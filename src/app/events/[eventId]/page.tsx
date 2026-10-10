import EventDetailsClient from "./EventDetailsClient";
import { Suspense } from "react";

export default function EventDetailsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">Loading...</div>}>
      <EventDetailsClient />
    </Suspense>
  );
}
