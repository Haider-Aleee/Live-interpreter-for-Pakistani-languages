/**
 * Shared constants. Mirrors translator/src/config.py where relevant; keep them in sync.
 */

// Five people per meeting (BUILD_PROMPT §1). Enforced by the token route and by
// LiveKit's room limit (plus one seat for the translator agent).
export const MAX_PARTICIPANTS = 5;

// Participant attribute carrying each participant's language.
export const PARTICIPANT_LANG_ATTR = "lang";

// Dispatch name of the translator worker. Must match AGENT_NAME in translator/src/agent.py.
export const TRANSLATOR_AGENT_NAME = "meeting-interpreter";

// Translated tracks: tx:<speaker identity>:<target language>.
export const TRANSLATION_TRACK_PREFIX = "tx:";
// Captions text stream topic.
export const CAPTION_TOPIC = "lk.translation";
// Agent attribute per pair: tx_status:<speaker>:<lang> = active | reconnecting | paused | unavailable.
export const AGENT_STATUS_ATTR_PREFIX = "tx_status:";

// LiveKit join tokens are short-lived; a connected client is refreshed by LiveKit.
export const TOKEN_TTL_SECONDS = 10 * 60;

// Signed guest cookie, tied to one participant and one meeting.
export const GUEST_COOKIE = "lt_guest";
export const GUEST_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;
