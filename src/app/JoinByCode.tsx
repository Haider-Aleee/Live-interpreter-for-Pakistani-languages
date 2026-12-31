"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { JOIN_CODE_PATTERN, normaliseJoinCode } from "@/lib/join-code";

export default function JoinByCode() {
  const router = useRouter();
  const id = useId();
  const [code, setCode] = useState("");
  const valid = JOIN_CODE_PATTERN.test(normaliseJoinCode(code));

  return (
    <form
      className="field"
      style={{ padding: "20px 0" }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) router.push(`/session/${normaliseJoinCode(code)}`);
      }}
    >
      <label className="label" htmlFor={id}>
        Have a code?
      </label>
      <div className="row-gap">
        <input
          id={id}
          className="text-field"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. 7KQ2MXP9RA"
        />
        <button className="btn btn-outline" disabled={!valid}>
          Join
        </button>
      </div>
    </form>
  );
}
