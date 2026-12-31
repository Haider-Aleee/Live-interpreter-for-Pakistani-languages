/**
 * Row-level security, tested against real Postgres (PGlite) with the real migration.
 * BUILD_PROMPT Phase 3: one host cannot read another host's data; guests get nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HOST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const MEETING_A = "aaaaaaaa-1111-4000-8000-000000000001";
const MEETING_B = "bbbbbbbb-1111-4000-8000-000000000002";
const PART_A = "aaaaaaaa-2222-4000-8000-000000000001";
const SEG_A = "aaaaaaaa-3333-4000-8000-000000000001";
const TABLES = ["meetings", "participants", "glossary_terms", "segments", "flags"];

let db: PGlite;

async function as(role: "anon" | "authenticated" | "service_role", sub?: string) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    sub ? JSON.stringify({ sub, role }) : "",
  ]);
  await db.exec(`set role ${role}`);
}

async function count(table: string): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
  return r.rows[0].n;
}

beforeAll(async () => {
  db = new PGlite();
  const dir = join(process.cwd(), "supabase");
  await db.exec(readFileSync(join(dir, "tests", "auth-stub.sql"), "utf8"));
  await db.exec(readFileSync(join(dir, "migrations", "0001_init.sql"), "utf8"));
  await db.exec(`
    insert into auth.users (id) values ('${HOST_A}'), ('${HOST_B}');
    insert into public.meetings (id, host_id, join_code, title, mode)
      values ('${MEETING_A}', '${HOST_A}', 'AAAAAAAAAA', 'A', 'online'),
             ('${MEETING_B}', '${HOST_B}', 'BBBBBBBBBB', 'B', 'room');
    insert into public.participants (id, meeting_id, display_name, lang, consented_at)
      values ('${PART_A}', '${MEETING_A}', 'Guest', 'ur', now());
    insert into public.glossary_terms (meeting_id, source, target)
      values ('${MEETING_A}', 'BISP', 'BISP'), ('${MEETING_B}', 'x', 'y');
    insert into public.segments (id, meeting_id, participant_id, source_lang, target_lang, engine, spoken_at)
      values ('${SEG_A}', '${MEETING_A}', '${PART_A}', 'ur', 'en', 'fake', now());
    insert into public.flags (segment_id, participant_id, reason)
      values ('${SEG_A}', '${PART_A}', 'meaning');
  `);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("row-level security", () => {
  it("is enabled on every table", async () => {
    await db.exec("reset role");
    const r = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r'`,
    );
    expect(r.rows.map((x) => x.relname).sort()).toEqual([...TABLES].sort());
    expect(r.rows.every((x) => x.relrowsecurity)).toBe(true);
  });

  it("lets a host read only their own meeting and its rows", async () => {
    await as("authenticated", HOST_A);
    expect(await count("meetings")).toBe(1);
    expect(await count("participants")).toBe(1);
    expect(await count("glossary_terms")).toBe(1);
    expect(await count("segments")).toBe(1);
    expect(await count("flags")).toBe(1);
    const r = await db.query<{ id: string }>("select id from public.meetings");
    expect(r.rows[0].id).toBe(MEETING_A);
  });

  it("hides one host's data from another host", async () => {
    await as("authenticated", HOST_B);
    const r = await db.query<{ id: string }>("select id from public.meetings");
    expect(r.rows.map((x) => x.id)).toEqual([MEETING_B]);
    expect(await count("participants")).toBe(0);
    expect(await count("segments")).toBe(0);
    expect(await count("flags")).toBe(0);
    const g = await db.query<{ source: string }>("select source from public.glossary_terms");
    expect(g.rows.map((x) => x.source)).toEqual(["x"]);
  });

  it("shows nothing to a signed-in user with no meetings", async () => {
    await as("authenticated", "cccccccc-0000-4000-8000-000000000003");
    for (const t of TABLES) expect(await count(t)).toBe(0);
  });

  it("gives guests (anon) no access at all", async () => {
    for (const t of TABLES) {
      await as("anon");
      await expect(count(t)).rejects.toThrow(/permission denied/);
    }
  });

  it("does not let hosts write directly", async () => {
    await as("authenticated", HOST_A);
    await expect(
      db.query("update public.meetings set title = 'x' where id = $1", [MEETING_A]),
    ).rejects.toThrow(/permission denied/);
    await expect(db.query("delete from public.segments")).rejects.toThrow(/permission denied/);
    await expect(
      db.query(
        "insert into public.meetings (host_id, join_code, title, mode) values ($1, 'ZZZZZZZZZZ', 't', 'online')",
        [HOST_A],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("lets the server (service_role) read everything", async () => {
    await as("service_role");
    expect(await count("meetings")).toBe(2);
  });

  it("deletes everything attached to a meeting when it is deleted", async () => {
    await as("service_role");
    await db.query("delete from public.meetings where id = $1", [MEETING_A]);
    expect(await count("participants")).toBe(0);
    expect(await count("segments")).toBe(0);
    expect(await count("flags")).toBe(0);
    const g = await db.query<{ n: number }>(
      "select count(*)::int as n from public.glossary_terms where meeting_id = $1",
      [MEETING_A],
    );
    expect(g.rows[0].n).toBe(0);
  });
});
