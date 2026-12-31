/**
 * LiveKit contract: tokens, room size, closing rooms, webhooks. `backend.ts`
 * picks the real implementation (livekit-server-sdk) or a fake for tests.
 */
import {
  AccessToken,
  RoomAgentDispatch,
  RoomConfiguration,
  RoomServiceClient,
  WebhookReceiver,
  type WebhookEvent,
} from "livekit-server-sdk";
import {
  MAX_PARTICIPANTS,
  PARTICIPANT_LANG_ATTR,
  TOKEN_TTL_SECONDS,
  TRANSLATOR_AGENT_NAME,
} from "./config";
import type { LangCode } from "./languages";

// ParticipantInfo.Kind.AGENT in the LiveKit protocol (not re-exported by the SDK).
const PARTICIPANT_KIND_AGENT = 4;

export interface TokenRequest {
  room: string; // the meeting id
  identity: string; // the participant id
  name: string;
  lang: LangCode;
}

export interface LiveKitGateway {
  readonly serverUrl: string;
  mintToken(req: TokenRequest): Promise<string>;
  /** People (not agents) in the room, excluding `exceptIdentity`. 0 if the room does not exist. */
  countPeople(room: string, exceptIdentity?: string): Promise<number>;
  deleteRoom(room: string): Promise<void>;
  receiveWebhook(body: string, authHeader: string | null): Promise<WebhookEvent>;
}

function buildToken(apiKey: string, apiSecret: string, req: TokenRequest): AccessToken {
  const at = new AccessToken(apiKey, apiSecret, {
    identity: req.identity,
    name: req.name,
    ttl: TOKEN_TTL_SECONDS,
    attributes: { [PARTICIPANT_LANG_ATTR]: req.lang },
  });
  // One room only, no admin rights. canUpdateOwnMetadata lets a participant
  // change only their own attributes (their language).
  at.addGrant({
    roomJoin: true,
    room: req.room,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
    canUpdateOwnMetadata: true,
  });
  // Applied only when LiveKit creates the room: dispatches the translator.
  // An empty room may close; the meeting stays open and the next join recreates it.
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: TRANSLATOR_AGENT_NAME })],
    maxParticipants: MAX_PARTICIPANTS + 1, // + the translator
    emptyTimeout: 5 * 60,
    departureTimeout: 60,
  });
  return at;
}

export class LiveKitCloudGateway implements LiveKitGateway {
  private rooms: RoomServiceClient;
  private webhooks: WebhookReceiver;

  constructor(
    readonly serverUrl: string,
    private apiKey: string,
    private apiSecret: string,
  ) {
    const httpUrl = serverUrl.replace(/^ws(s?):\/\//, "http$1://");
    this.rooms = new RoomServiceClient(httpUrl, apiKey, apiSecret);
    this.webhooks = new WebhookReceiver(apiKey, apiSecret);
  }

  mintToken(req: TokenRequest) {
    return buildToken(this.apiKey, this.apiSecret, req).toJwt();
  }

  async countPeople(room: string, exceptIdentity?: string) {
    try {
      const list = await this.rooms.listParticipants(room);
      return list.filter(
        (p) => Number(p.kind) !== PARTICIPANT_KIND_AGENT && p.identity !== exceptIdentity,
      ).length;
    } catch {
      return 0; // room not created yet
    }
  }

  async deleteRoom(room: string) {
    try {
      await this.rooms.deleteRoom(room);
    } catch {
      // Already gone.
    }
  }

  receiveWebhook(body: string, authHeader: string | null) {
    return this.webhooks.receive(body, authHeader ?? undefined);
  }
}

/** Test double: signs real tokens with a dummy key; records calls. */
export class FakeLiveKitGateway implements LiveKitGateway {
  readonly serverUrl = "ws://127.0.0.1:7880";
  people = new Map<string, Set<string>>();
  deleted: string[] = [];
  private key = "devkey";
  private secret = "fake-livekit-secret-for-tests-only-0123456789";

  mintToken(req: TokenRequest) {
    return buildToken(this.key, this.secret, req).toJwt();
  }
  async countPeople(room: string, exceptIdentity?: string) {
    return [...(this.people.get(room) ?? [])].filter((i) => i !== exceptIdentity).length;
  }
  async deleteRoom(room: string) {
    this.deleted.push(room);
    this.people.delete(room);
  }
  receiveWebhook(body: string, authHeader: string | null) {
    return new WebhookReceiver(this.key, this.secret).receive(body, authHeader ?? undefined);
  }
}
