import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { isMeetingOpen } from "@/lib/data/types";
import { requireHostPage } from "@/lib/host-page";
import { uuidSchema } from "@/lib/schemas";
import ShareView from "./ShareView";

export const metadata: Metadata = { title: "Share meeting · Live Interpreter" };

async function baseUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${h.get("host")}`;
}

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { b, host } = await requireHostPage(`/host/${id}`);
  if (!uuidSchema.safeParse(id).success) notFound();
  const meeting = await b.store.getMeetingForHost(host.id, id);
  if (!meeting) notFound();

  const link = `${await baseUrl()}/session/${meeting.joinCode}`;
  const qrSvg = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });

  return (
    <ShareView
      meeting={{
        id: meeting.id,
        title: meeting.title,
        mode: meeting.mode,
        joinCode: meeting.joinCode,
        isTranscriptSaved: meeting.isTranscriptSaved,
        isOpen: isMeetingOpen(meeting),
        glossaryCount: meeting.glossary.length,
      }}
      link={link}
      qrSvg={qrSvg}
    />
  );
}
