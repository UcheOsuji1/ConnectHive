# Hive Live production architecture

## Decision

Evaluate a separate, approved LiveKit Cloud staging project while keeping the existing self-hosted loopback for development. Preserve the TrueHive Hive, room and conversation IDs. Assign an opaque provider room ID per call generation, with admitted participants and cleanup associated with that generation.

Hosted temporary groups already use unique provider generation IDs. Ended generations deny fresh TrueHive admission and invalidate their invitations. Dedicated rooms and older integration entry points still use stable provider room names. Adding application-owned rotation on membership or audience revocation remains a production gate.

## Provider guarantees and limits

LiveKit documents that access tokens control admission and that already connected participants receive refreshed credentials. An expired initial token does not disconnect a participant. In self-hosted deployments, removal or a permission update leaves previously issued credentials valid within the provider's token policy. Cloud provides revocation of cached credentials, with a documented default clock tolerance and a finite revocation period. Use the provider's explicit revocation cutoff during a managed staging evaluation. TrueHive has verified fresh-request denial and durable provider cleanup on local fixtures. Cached credential behavior and managed cutover guarantees have yet to be independently verified. [LiveKit token lifecycle](https://docs.livekit.io/frontends/reference/tokens-grants/#token-lifecycle) · [RoomService API](https://docs.livekit.io/reference/other/roomservice-api/)

A short grant, an application-only admission check, and post-join removal reduce the exposure window. They provide no assurance that unauthorized media was never received. Hosted generation termination limits effects of an obsolete cleanup job to the ended provider room. A retired generation must stop carrying sensitive media before authorized participants move. Changing the provider room name does not revoke credentials previously issued for the old room.

## Deployment and operational requirements

- Stage with distinct provider projects, keys and API origins. Use trusted HTTPS/WSS signaling, UDP media and a tested relay path over TURN/TLS for blocked networks. Test on actual devices and restricted networks.
- Keep provider secrets server-side. Existing development variables are `HIVE_LIVE_DEV`, `VITE_HIVE_LIVE_DEV`, `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. A future deployment needs a dedicated production feature gate, a trusted HTTPS RoomService origin and a verified webhook secret. Those production knobs are a design requirement and are currently unavailable.
- Record the actor, target, generation, enqueue time, retry count and result for cleanup. Alert on oldest pending work, repeated provider failures, overdue room closure and admission conflicts. Exercise worker restarts and make rollback capable of draining existing work.
- Managed costs depend on participant minutes, egress, relayed media and geography. Self-hosting gives more deployment control and adds SFU and TURN capacity, TLS renewal, bandwidth, monitoring, failover and on-call costs. [Self-hosting overview](https://docs.livekit.io/transport/self-hosting/)
- A self-hosted alternative requires provider-integrated admission for initial connection and reconnect, with no direct signaling path around enforcement. A separate application token endpoint or an after-join webhook is insufficient. That approach requires maintaining provider integration and testing reconnect, failover and admission under load.

## Acceptance gates and approval

1. Approve a staging provider, region, retention terms, budget cap and intended test users before any external provisioning. Provision a staging project, create staging-only credentials in the secret store and provide the staging API origin and allowed app origins. Keep production disabled.
2. Implement rotation for direct, hosted and dedicated conversations where revocation changes the authorized audience. Stop publication in the superseded generation, require current eligibility for a replacement, and keep retries scoped to the old generation.
3. Independently establish that revoked participants cannot publish, subscribe, receive data or view current private media after cutover. Include refresh, concurrent join, outage and worker-restart cases, and verify that old cleanup cannot affect replacements.
4. Verify private direct and pair sessions against unauthorized administrative access. Exercise room and role restoration, tab conflicts, physical devices, relay fallback and real network interruption. Obtain a separate production rollout approval after the gates pass.

No hosted project, paid service or production configuration was created for Increment 5F.2.

## Increment 5G release boundary

The release gate remains closed. The production client build omits the enabled calling entry points even when the development Vite flag is supplied. The server independently rejects RTC requests in production mode and ordinary Chat and protected attachments use their own authorization and storage. The local signaling-interruption test covers SDK reconnection and a fresh TrueHive access check. It provides no measurement of cached credential acceptance or private media exposure after revocation.

An approved evaluation needs a separate LiveKit Cloud project and test-only users, agreed region and retention, a budget cap, and egress monitoring. Install its URL and provider credentials as server-only `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in the staging secret store. The current code rejects any non-loopback endpoint even with those values. A separately reviewed staging integration must accept only the approved origin, configure the corresponding HTTPS RoomService endpoint, verify signed provider webhook events with project credentials and preserve the existing production hard-off gate. Browser configuration may receive the signaling URL through the authorized grant response. It must receive neither the API key nor the signing secret.

Before enabling any rollout, test direct, hosted and dedicated media at the generation boundary. Establish that revoked identities cannot receive or publish current media during cutover. Verify restoration, TURN/TLS on restrictive networks, provider outage recovery and worker restart. Track provider join and disconnect results, reconciliation lag, authorization denials and pending cleanup age. A release flag is the last step after evidence review and explicit production approval. [LiveKit tokens and revocation](https://docs.livekit.io/frontends/reference/tokens-grants/#token-lifecycle) · [LiveKit deployment requirements](https://docs.livekit.io/transport/self-hosting/)
