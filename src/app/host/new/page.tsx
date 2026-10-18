import CreateEventClient from "./CreateEventClient";
import { Suspense } from "react";

export const metadata = {
  title: "Create Event — QueueFlow",
  description: "Create a live queue event on QueueFlow and start accepting attendees.",
};

export default function CreateEventPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">Loading...</div>}>
      <CreateEventClient />
    </Suspense>
  );
}
