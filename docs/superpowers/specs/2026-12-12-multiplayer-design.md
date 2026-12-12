# Blockhaven multiplayer and the Server app: design

Status: for Connor's approval, 2026-12-12. Nothing is built until it is approved.

## What this is, in one paragraph

Block Haven gets online play. A world can be hosted on your own computer, a friend's, or a spare
computer left on as a server. You let friends in with invites. A new **Blockhaven Server** app has
every option (game version, mods or the Haven Unbound pack, players, backups, rules), and the game's
pause menu gets **Invite friends**, which opens the world you are already playing to friends without
stopping. Both run the same server underneath. Haven Unbound works online from the first release.

## Why now

The 2.6 content Connor wants next (peaceful mobs, ruins, compact on/off wiring) and the tech mod
family (power, conveyors, auto-crafters) are much harder to make work online after they are built.
Building the online foundation first means each of them is designed for it from day one.

## What Connor decided (2026-12-12)

- One server program that runs on his computer, a friend's, or a spare computer.
- He gives friends access to his server. The program has lots of options, picks the game version, and
  makes including mods easy.
- Several ways in, players choose: same wifi, Tailscale (or a similar private-network tool), address
  and port opening, and join codes later.
- Per-friend invites. A friend's first join makes their name theirs on that server. The host can
  remove people and make admins. No Blockhaven accounts.
- Haven Unbound works online in the first multiplayer release, even though that makes the release
  later (it needs a new mod API and updated mods).
- A separate Server app with full options, **plus** an in-game "Invite friends" for the world you are
  playing. Both run the same server engine.
- Gameplay defaults (proposed, not objected to): up to 10 players; shared world, time and weather;
  each player has their own inventory, health, hunger and spawn; achievements earned online count to
  the player's own record; PvP off; chat on T, player list on Tab, names over heads; single-player
  worlds copy in and out of servers; automatic backups.

## Goals

1. Play a world with friends in other houses, with no Blockhaven-run service required.
2. Host from the game in one click, or from the Server app with full control.
3. The server decides the game version and mods; a joining friend's launcher gets the right ones by
   itself.
4. Haven Unbound, including its machines, wands, felling, minimap and achievements, works online.
5. Single-player keeps working and feels the same.

## Non-goals (for the first multiplayer release)

- Public servers for strangers, server browsers on the internet, moderation tools beyond kick, remove
  and admin.
- Blockhaven accounts, a sign-in website, or any Blockhaven-run service. (Join codes, later, are the
  one exception and are a separate decision.)
- Strong anti-cheat. Players are friends; the server checks enough to keep the world consistent.
- Voice chat. Phones and tablets. Cross-version play (everyone runs the server's exact version).
- Playing online from the browser version of the game (it can still play single-player).

## Anti-goals (failure even if it technically works)

- A friend has to match game versions or mods by hand.
- Single-player gets slower, laggier or less reliable than 2.5.
- Someone can join as somebody else, or join a server they were never invited to.
- Anything that needs a Blockhaven server online for friends to play together.
- Mods that only work in single-player, or a mod API that makes authors write everything twice.

## Constraints from how things work today

- The world (terrain, blocks, light, physics, mobs) has no ties to the game window (`src/world.js`,
  `physics.js`, `entities.js` use no `document` or `window`). It can run in a server with no screen.
- The game's rules (breaking, placing, inventories, furnaces, buckets, doors, damage, saving, mod
  events) live in `src/main.js` together with the screen and controls (1572 lines, 36 uses of
  `document`/`window`). Separating them is the biggest piece of work.
- Mods run in the game page today, and the API assumes one player (`api.player`). The minimap mod
  needs to read the world near the player and draw every frame; the machine mods change the world.
- Saves are one JSON file per world, rewritten every 15 seconds (`src/worlds.js`,
  `desktop/main.js`). Mod data per world is kept in local storage (`modStoreKey`).
- The player name is a launcher setting passed as `--player-name`. Nothing proves who anyone is.
- The launcher already installs game versions, matches mod versions to a game version
  (`src/core/mod-match.js`), and installs packs. Older launchers (0.5, 0.6) must keep working
  against the published catalogs.
- One browser-like process at a time in a cloud test container.
- Everything original: names, art, sounds.

## Approaches considered

**How the server program is shaped** (Connor picked the last):
1. A Servers page in the launcher. Reuses version and mod installing, but the launcher grows and a
   server stops when someone closes it.
2. A separate Server app only. Full options and runs without a window, but no quick way to play with
   friends from a world you are already in.
3. **A separate Server app, plus "Invite friends" in the game's pause menu, one engine under both.**
   Covers the always-on spare computer and "come join me now".

**How the game itself runs** (builder-level, my call):
1. Keep single-player as it is and add a separate online mode. Two ways of running every rule, every
   bug fixed twice, and mods would behave differently online.
2. **Every world runs on a server engine; single-player runs it privately inside the game.** One way
   of running the rules. "Invite friends" just opens the private server to the network. Mods have one
   model. Cost: the big split of `main.js` must come first, and single-player must not get slower.

**How mods work online** (builder-level, my call):
1. Mod scripts only on the server, with the screen parts sent over the network. The minimap cannot
   work this way (it reads hundreds of blocks per frame).
2. Two separate scripts per mod. Authors split every mod by hand, and shared code is awkward.
3. **One script per mod, run in both places, told which side it is on, with a way to send messages
   between the sides.** Most mods are only server-side logic plus a little on-screen code.

## The design

### 1. The server engine (in the game repository)

The game's rules move out of `main.js` into a **server engine**: the world, every player, mobs,
dropped items, furnaces and containers, fluids and growth, time and weather, achievements, saving,
and the server side of mods. It is plain JavaScript with no window, so it runs:

- inside the game, privately, for single-player (in a separate process from the screen so the screen
  never stutters while the world works);
- inside the game, opened to the network, when you press Invite friends;
- inside the Server app, with no window at all.

The game window becomes a **client**: it shows the world, plays sounds, reads keys and the mouse, runs
the screens (inventory, crafting, furnaces), and sends what the player does to the engine. Your own
movement is shown at once and the engine checks it, so walking feels the same as today even on a slow
connection.

The engine ships inside each game version. The Server app does not have its own copy of the rules: it
downloads the chosen game version and runs that version's engine. So a server always plays exactly
like the game version it says it is.

Only game versions that contain the engine can be hosted or joined. Older versions stay single-player.

**Rules the engine keeps for every player:** each player has their own inventory, armor, health,
hunger, air, spawn point, game mode and achievements progress. Everyone shares the world, the time of
day and the weather. Containers (chests, furnaces, mod machines) are shared: two players can have the
same chest open and see each other's changes. Doors, buckets, farming and everything else behave as
in single-player.

**Checks the server makes** (enough for friends, not anti-cheat): a player can only break or place
within reach, only place what they carry, only take what a container holds, and can't move faster
than flying allows. Anything that fails is undone on that player's screen.

### 2. Saves

The world save becomes a folder: world info, one file per player, mod data, and the world's edits
split into regions, so saving a big shared world only writes what changed. A 2.5 world is converted
the first time a newer game opens it, and the 2.5 file is kept untouched beside it (the same rule 2.5
used for 2.4 worlds). In single-player the one player's file holds what the 2.5 save held for the
player.

Mod data moves from local storage into the world folder, so it travels with the world to a server and
back.

Copying a world: the Server app can import any single-player world from any installation, and export
a server world back as a single-player world (every player's inventory is kept in the world; the
person who exports it plays as themselves if they were on the server, else as the host).

### 3. Playing together

- **Chat** on T (rebindable), with messages from the server (joins, leaves, deaths, achievements).
- **Player list** while holding Tab: names, and a mark for admins.
- **Names over heads.** Other players are drawn as a simple original figure in a colour chosen from
  their name, holding what they hold.
- **Sounds** of other players' actions are heard where they happen.
- **Death:** drops your items where you died (unless the server keeps inventories), respawn at your
  own spawn point.
- **Admin commands** in chat, for the host and admins: change a player's game mode, teleport to a
  player, set time, set weather, kick, and save now. Plain words, e.g. `/mode Sam creative`.
- **Pause** no longer stops the world when other players are in it. In single-player with nobody
  invited, pausing stops time as it does today.

### 4. Joining a server: invites and identity

**Invites.** In the Server app, or from Invite friends in the game, the host makes an invite for a
friend (optionally with their name). An invite is a short piece of text that can be sent in any chat
app, e.g. `bh-invite:` followed by a code. It holds: the server's name, every address it can be
reached at (home wifi, Tailscale, public), the server's identity fingerprint, and a one-time secret.
It works once and expires after 7 days unless the host changes that.

**Identity, without accounts.** Each launcher makes its own secret key the first time it is needed.
On a friend's first join with an invite, their launcher shows the server their public key, and the
server records "this key is Sam". From then on Sam joins with no invite: the server asks Sam's
launcher to prove it holds the key. Nobody else can be Sam on that server. Lose the key (new
computer) and the host makes a new invite, which can hand the name over.

The server has an identity key too, and the invite carries its fingerprint, so a friend's launcher
never connects to an impostor at the same address.

**Names.** On a server, your name is the one you first joined with. The host can rename a player.
Two players can't have the same name on one server.

### 5. The ways in

All on at once; the server shows the host every address it can be reached at, and invites include
all of them. A friend's game tries them in order and uses the first that answers.

- **Same wifi:** servers on the home network appear in the Multiplayer list by themselves.
- **Tailscale or a similar private-network tool:** the Server app notices the computer's Tailscale
  address and lists it. The host shares that computer with friends in Tailscale (Tailscale's own
  guide covers this); nothing else is needed.
- **Address and port:** the server listens on one port (default 47 474, changeable). The app shows the
  public address and checks whether the port is reachable from outside, with a plain explanation of
  how to open it when it isn't. If the router allows it, the app opens the port itself (UPnP), with an
  option to turn that off.
- **Join codes (later, separate decision):** a small relay service passes traffic for servers that
  can't be reached any other way. It costs money to run and is one more thing to keep up, so it is
  designed for but not built in the first release.

### 6. Getting the right version and mods (launcher)

A server announces its game version and its exact mod list (ids, versions, and a hash of each file).
The launcher gets a **Servers** section where friends paste invites and see the servers they have
joined. Pressing Play on a server:

1. The launcher uses a hidden installation for that server (one per server, kept between joins).
2. It installs that game version, and installs exactly the server's mods: from the Haven Unbound
   catalogs when they are published there, and straight from the server for mods the host added from a
   file.
3. It starts the game straight into the server.

The game's own Multiplayer screen (on the title screen) lists the same servers plus those found on
the home wifi. If a server needs a different version or different mods than the game that's running,
the game says so and offers to restart through the launcher into the right setup. Joining from the
game without the launcher (for example from a game started by hand) works only when the version and
mods already match.

**Mods only for your own screen.** A mod can say it is screen-only (the minimap is). The server can
allow players to add screen-only mods of their own; it is off by default. Every other mod must match
the server exactly.

### 7. The mod API 2.0

The new API is mod API **2.0**. It keeps everything mods use today and changes three things:

- **Sides.** A mod's script runs on the server and on each player's game. `api.side` says which.
  World changes, events, containers, block memory, achievements and storage happen on the server. The
  HUD panel, keys, toasts, sounds on your own screen and reading the nearby world for drawing happen
  on the player's game. Calling a server-only member on a player's game (or the other way) throws a
  clear error naming the member and the side.
- **Players.** `api.player` becomes "the player this is about": every event carries `player`, and
  `api.players` lists everyone online. Things that act on a player take that player (`player.give`,
  `player.teleport`, `player.raycast`...). On a player's game, `api.player` is you.
- **Messages between sides.** `api.net.send(name, data)` on a player's game reaches the server's
  `api.net.on(name, (data, player) => …)`, and the server can send to one player or to all. Small JSON
  only, with a size limit.

Mods made for API 1.x do not run in games that have multiplayer; they stay on the older game versions
the launcher already serves them for (published versions never change). The content-only parts of a
1.x mod (`content.json`) are not enough reason to keep the old API alive.

The game repository implements it (`src/modding.js`) with tests; Modding-Support documents it, with
schemas, validation, a two-sided example mod, and a guide for moving a 1.4 mod to 2.0.

### 8. Haven Unbound online

All 16 mods move to versions for the multiplayer game (3.0.0, for game versions with the engine and
mod API `^2.0.0`), and the pack gets a matching 3.0.0. Every mod's behaviour is checked with two
players: machines run on the server and both players see them; the wands, felling and vein mining
work for whoever uses them; lifts and waystones carry the player who uses them; the minimap is a
screen-only mod; each player earns achievements for themselves. The four mods that stayed at 2.0.0
move too, because 1.x mods don't run on the new game.

### 9. The Blockhaven Server app (Blockhaven-Multiplayer-Server repository)

A desktop app for Windows, macOS and Linux, released and self-updating the way the launcher is. It can
run several servers (one at a time per port).

What you see, per server:

```
 Blockhaven Server                                     [ + New server ]
 ┌───────────────┬──────────────────────────────────────────────────┐
 │ Saturday Crew │  Saturday Crew            ● Running   [ Stop ]    │
 │ Test World    │  Game 2.6.0 · Haven Unbound 3.0.0 · 3/10 online   │
 │               │                                                   │
 │               │  Overview  Players  World  Mods  Settings  Console│
 │               │  ─────────────────────────────────────────────── │
 │               │  Ways in                                          │
 │               │   Home wifi   192.168.1.20:47474   ✓              │
 │               │   Tailscale   crew-pc:47474        ✓              │
 │               │   Internet    81.2.69.160:47474    ✗ port closed  │
 │               │                                [ How to fix ]     │
 │               │  [ Make an invite ]                               │
 │               │  Online: Connor, Sam, Riley                       │
 └───────────────┴──────────────────────────────────────────────────┘
```

- **Overview:** start, stop, restart; status; ways in with a reachability check; make an invite;
  who is online.
- **Players:** everyone who has joined, invites waiting to be used, remove a player, make admin,
  change game mode, rename.
- **World:** new world (name, seed, world type, as the game offers), import a single-player world,
  export, backups (every N hours, keep M, restore one), save now.
- **Mods:** the Haven Unbound pack, mods from the catalog, or mod files; versions matched to the
  server's game version the way the launcher does it. Allow screen-only mods on or off.
- **Settings:** server name and welcome message, max players, port, open port automatically, show on
  home wifi, game version, difficulty, default game mode, PvP, keep inventory on death, mob spawning,
  day and night cycle, weather, spawn protection radius, how far players can see (a cap), autosave
  interval, invite expiry.
- **Console:** the server log, and the admin commands typed directly.
- **Running without a window:** an option to start a server when the computer starts and run it in
  the background (tray icon on Windows and macOS; a plain command on Linux), for the spare computer.

It shares the launcher's code for installing game versions, reading catalogs and matching mods,
rather than copying it.

### 10. Invite friends (in the game)

In the pause menu of a single-player world: **Invite friends**. It opens the world's private server to
the network, shows the ways in (as the Server app does) and makes invites. The world keeps running
while you are in menus once someone has joined. Closing the game stops the server and everyone is
told. The world stays your single-player world; it can be moved into the Server app later.

A world opened this way uses the mods of the installation it is played in, and friends' launchers fetch
those.

## Order of building (each step ships as game snapshots or unpublished versions)

1. **Split the engine out of the game**, single-player running through it. Nothing visible changes;
   all existing tests must still pass, and single-player must be no slower.
2. **Play over the network:** the connection, other players, chat, list, invites, identity, the ways
   in, Invite friends, the Multiplayer screen, the new save folder.
3. **Mod API 2.0** in the game and in Modding-Support.
4. **Haven Unbound 3.0** and pack 3.0, tested with two players.
5. **The Server app**, and the launcher's Servers section and server joining.
6. **Release** of the game, launcher, Server app, mods and pack together, on Connor's word.
7. Later, separately: join codes and the relay.

## Calls made while writing this (not decided by Connor)

- **An invite is always needed**, also on the home wifi; the wifi list is only a shortcut. The host's
  own computer needs none. Clicking a found server without an invite says to ask the host for one.
  (A Tailscale or home address is not trusted as proof of anything.)
- **Mods the host added from a file:** a friend's launcher asks once per server before running them
  ("These mods are not from the Blockhaven catalog and come from <server>. Only allow them if you
  trust the host."). Catalog mods need no prompt.
- **Achievements earned on a server** are kept per player by the server and recorded in the
  installation the player joined with (the hidden one for that server). They are not merged into the
  player's other installations.
- **Mod block and item ids** move from local storage into the world folder, so a world carries its
  own ids to a server and back.
- **The launcher identity key** lives in the launcher's data folder, where a game it started can read
  it; one key per launcher, the same for every server.
- **The game asks the launcher to restart it** into a server's setup through a small handoff the
  launch contract gains (the game exits with a request the launcher reads). If the launcher has
  already closed, the game tells the player to open the launcher and press Play on the server.

## Left to the builder

- The wire format and how often positions are sent; compression of chunks.
- How the engine runs inside the game (a worker or a separate process) as long as the screen never
  waits on it, and how the Server app runs a game version's engine.
- How the Server app shares the launcher's code (shared package, or depending on the launcher's
  repository).
- The exact look of the new screens, within the sketch above and the game's and launcher's existing
  style.
- The admin command list beyond those named above.
- Test setup: an engine in Node with two clients in one headless browser is expected.

## Decided after the review (Connor, 2026-12-12)

- **Multiplayer is game 2.6.0.** The planned content (peaceful mobs, ruins, compact wiring) moves to
  2.7 and is built on the engine. Small 2.5.x fixes can keep shipping from `main` while 2.6 is built;
  the engine work stays on its own branch or behind snapshots until it is ready, and 2.5.x fixes are
  carried into it.
- **The spare computer is a Windows 11 mini PC** (no built-in screen, a monitor can be plugged in).
  So the Server app runs a game version's own desktop build; no separate server-only build of the
  game is needed. The Server app must keep running with no monitor plugged in, start when Windows
  starts, and be reachable from its tray icon. Linux and macOS are supported the same way; a
  server-only build for machines with no desktop is not part of this design.
- Join codes: whether to run the relay at all, and who pays for it, is still open (step 7).
