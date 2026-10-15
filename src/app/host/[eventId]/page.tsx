import HostDashboardClient from "./HostDashboardClient";
import { Suspense } from "react";

export default function HostDashboardPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">Loading Dashboard...</div>}>
      <HostDashboardClient />
    </Suspense>
  );
}
