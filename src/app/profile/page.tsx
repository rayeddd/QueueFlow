import { Suspense } from "react";
import ProfileClient from "./ProfileClient";

export const metadata = {
  title: "Profile — QueueFlow",
  description: "View your QueueFlow account and session details.",
};

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">
          <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        </div>
      }
    >
      <ProfileClient />
    </Suspense>
  );
}
