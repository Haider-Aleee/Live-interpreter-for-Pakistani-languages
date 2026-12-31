import type { Metadata } from "next";
import Link from "next/link";
import { isMeetingOpen } from "@/lib/data/types";
import { requireHostPage } from "@/lib/host-page";

export const metadata: Metadata = { title: "Your meetings · Live Interpreter" };

export default async function HostPage() {
  const { b, host } = await requireHostPage("/host");
  const meetings = await b.store.listMeetings(host.id);

  return (
    <div className="page page-top">
      <div className="container container-wide">
        <div className="row-between" style={{ marginBottom: 24 }}>
          <h1 className="display display-lg">Your meetings</h1>
          <Link className="btn btn-dark" href="/host/new">
            New meeting
          </Link>
        </div>
        {meetings.length === 0 ? (
          <p className="body">No meetings yet. Create one to get a link and QR code.</p>
        ) : (
          <ul className="list">
            {meetings.map((m) => (
              <li key={m.id} className="list-row">
                <Link href={`/host/${m.id}`} className="list-link">
                  <span className="list-title">{m.title}</span>
                  <span className="list-meta">
                    {m.mode === "room" ? "In-room" : "Online"} · {isMeetingOpen(m) ? "Open" : "Ended"} ·{" "}
                    {new Date(m.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <form action="/auth/signout" method="post" style={{ marginTop: 40 }}>
          <button className="btn-ghost">Sign out</button>
        </form>
      </div>
    </div>
  );
}
