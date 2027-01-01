# Star Siege

A small original fixed-shooter for the browser: five waves of Glorp aliens, then a boss fight.

Play: https://skitkod-ab.github.io/space-invaders-page/ (release, `master`)
Dev preview: https://skitkod-ab.github.io/space-invaders-page/dev/ (latest `dev`)

- Desktop: arrow keys move, Space fires, B fires the beam cannon, P pauses, M mutes the sound.
- Phone (landscape): left thumb is a floating joystick, right thumb fires (hold for auto-fire).

Bonus items: Glorps sometimes drop one when they die, and each hit on the boss may drop one. Fly into it
to collect: twin bolts = one more shot slot (2 at the start, up to 8), dome = a shield that absorbs all incoming
shots for 1.5 seconds from the first impact, bright blue orb = Twin Rail beam cannon (up to 3, three seconds between blasts, fire with B or X, or the BEAM button on phones), 1UP =
extra life. Losing a fighter costs the shield and two shot slots.

Online co-op: "2 PLAYERS ONLINE" on the title screen (or O). See `server/README.md` for the server.
`?local2` plays co-op on one keyboard (WASD + Space + E, arrows + Enter + /).

Plain HTML + JavaScript modules, no build step. To run locally: `python3 -m http.server` and open
http://localhost:8000.

Testing helpers: `?level=6` starts at that level, `?god` makes the fighter invincible,
`?retro` shows the original pixel-art sprites instead of the smooth vector ones.

Version: shown on the start screen as `<major>.<minor>`. Major is the number in `VERSION`; minor is the
number of commits since the major last changed. It is stamped in when GitHub Pages publishes the site.
