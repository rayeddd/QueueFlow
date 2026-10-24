import { Suspense } from "react";
import AuthClient from "./AuthClient";

export const metadata = {
  title: "Sign In / Register — QueueFlow",
  description: "Sign in or create an account on QueueFlow to manage your tickets and services.",
};

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#0B0A1A] flex items-center justify-center text-slate-400">
          <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        </div>
      }
    >
      <AuthClient />
    </Suspense>
  );
}
