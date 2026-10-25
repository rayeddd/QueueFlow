import EditEventClient from "./EditEventClient";
import { Suspense } from "react";

export default function EditEventPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">
          Loading Event Editor...
        </div>
      }
    >
      <EditEventClient />
    </Suspense>
  );
}
