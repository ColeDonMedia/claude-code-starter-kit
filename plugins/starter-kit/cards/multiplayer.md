# Card: multiplayer and online features

**When:** a game feature talks to a server or to other players: real-time or turn-based multiplayer, rooms, lobbies,
matchmaking, co-op, leaderboards, shared high-score tables.

## Rules
1. **The server is the authority.** Clients send inputs ("move left", "play this card"), never results ("I'm at x=500", "my
   score is 9,999"). The server runs the rules, using the same rule functions as the single-player game.
2. **Never trust the client:** validate every message (type, range, whose turn, cooldowns), rate-limit it, and drop
   messages for a room the player isn't in.
3. **Default server: Colyseus** (MIT) for rooms, state sync and matchmaking. It needs Node 22 or newer on the server, so say so
   in the plan and the host choice. Turn-based games may use plain HTTP and a database instead.
4. **The client predicts and the server corrects:** the player's own movement feels instant, other players are interpolated,
   and a correction from the server is smoothed, not snapped.
5. **Leaderboards accept a score only from the server's own record of the game** (or a replay it checks), never a number the
   client posts; names on them are filtered and reportable.
6. **Disconnects are expected:** a player can rejoin a room within a grace period, a host leaving doesn't end everyone's
   game, and a room with no players is closed.
7. **Children and chat:** free-text chat needs moderation and blocking; for a young audience, prefer preset phrases.
8. **Costs and limits are planned:** players per room, rooms per server, and what happens when the server is full.

## Prove it with tests
- A client message claiming a position or score is ignored; only inputs change state.
- An out-of-turn move, an out-of-range value and a message flood are each rejected (server tests, no browser).
- Two simulated clients in one room see the same state after the same inputs.
- A disconnected player rejoins within the grace period and keeps their place.
- A posted leaderboard score that the server didn't see played is refused.

## Common mistakes
Trusting client positions and scores; game rules written twice (client and server) and drifting apart; no rate limits; rooms
that never close; leaderboards topped by a posted 999,999 within a day of launch.
