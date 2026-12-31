import type { Metadata } from "next";
import { getBackend, MissingEnvError } from "@/lib/backend";
import { normaliseJoinCode, JOIN_CODE_PATTERN } from "@/lib/join-code";
import { isPunjabiEnabled } from "@/lib/languages";
import { getJoinInfo } from "@/lib/meetings";
import JoinClient from "./JoinClient";

export const metadata: Metadata = { title: "Join meeting · Live Interpreter" };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const code = normaliseJoinCode((await params).code);
  if (!JOIN_CODE_PATTERN.test(code)) return <Notice title="Meeting not found" text="Check the link or code and try again." />;

  let info;
  try {
    info = await getJoinInfo(getBackend(), code);
  } catch (e) {
    if (e instanceof MissingEnvError) {
      console.error(e.message);
      return <Notice title="Not available" text="This service is not configured yet." />;
    }
    throw e;
  }
  if (!info) return <Notice title="Meeting not found" text="Check the link or code and try again." />;
  if (!info.isOpen) return <Notice title="Meeting ended" text="This meeting has ended. Ask the host for a new link." />;

  return <JoinClient info={info} punjabiEnabled={isPunjabiEnabled()} />;
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="page">
      <div className="container" style={{ textAlign: "center" }} role="alert">
        <h1 className="display display-md" style={{ marginBottom: 16 }}>
          {title}
        </h1>
        <p className="body">{text}</p>
      </div>
    </div>
  );
}
