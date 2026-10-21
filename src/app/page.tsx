import type { Metadata } from "next";
import HomeClient from "./HomeClient";

export const metadata: Metadata = {
  title: "QueueFlow — Smart Virtual Queuing & Appointments",
  description: "A queue should not feel like waiting. It should feel like progress. Discover active virtual queues and book appointments nearby.",
};

export default function HomePage() {
  return <HomeClient />;
}
