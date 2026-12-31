import type { Metadata } from "next";
import { requireHostPage } from "@/lib/host-page";
import NewMeetingForm from "./NewMeetingForm";

export const metadata: Metadata = { title: "New meeting · Live Interpreter" };

export default async function NewMeetingPage() {
  await requireHostPage("/host/new");
  return <NewMeetingForm />;
}
