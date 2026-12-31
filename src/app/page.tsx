import Link from "next/link";
import JoinByCode from "./JoinByCode";

export default function Home() {
  return (
    <div className="page">
      <div className="container" style={{ textAlign: "center" }}>
        <h1 className="display display-xl enter" style={{ marginBottom: 20 }}>
          <em>Live</em> Interpreter
        </h1>
        <p className="body enter-d1" style={{ maxWidth: 360, margin: "0 auto 12px" }}>
          Speak Urdu or Punjabi, be heard in English: live interpretation for any meeting, through a link and your
          own earphones.
        </p>
        <p className="urdu enter-d1" lang="ur" dir="rtl" style={{ margin: "0 auto 40px" }}>
          اردو یا پنجابی بولیں، انگریزی میں سنے جائیں
        </p>

        <div className="enter-d2 form-stack">
          <Link className="btn btn-dark btn-block" href="/host/new">
            Create meeting
          </Link>
        </div>

        <div className="enter-d3" style={{ marginTop: 40, textAlign: "left" }}>
          <hr className="rule" />
          <JoinByCode />
          <hr className="rule" />
        </div>

        <p className="mono enter-d4" style={{ marginTop: 32 }}>
          Urdu · English{process.env.NEXT_PUBLIC_ENABLE_PUNJABI === "true" ? " · Punjabi" : ""}
        </p>
      </div>
    </div>
  );
}
