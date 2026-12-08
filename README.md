# Neon Pong

A responsive Pong game made with plain HTML, CSS, and JavaScript. Play against the computer locally or challenge a friend online using a peer-to-peer WebRTC connection.

## Run locally

Open `index.html` in a modern browser, or serve this folder from a local/static web server. The online mode requires a secure context (HTTPS, or localhost) and WebRTC support.

## Controls

- Move your paddle with the mouse, touch/drag, or **↑ / ↓** (W/S also work).
- First player to 7 points wins.
- Use **Restart** to begin a new match.

## Play online

Online play connects two browsers directly with a WebRTC data channel; there is no game server or account. Both people need to open the game over HTTPS (or localhost).

1. The host selects **Online → Create Room**, then sends the generated offer code to their friend.
2. The friend pastes it into the connection-code box and selects **Join Room**, then sends the generated answer code back.
3. The host pastes the answer code into the box and selects **Connect**. Once connected, the host starts the match.

This simple manual signaling approach avoids a server, but some restrictive networks may require a TURN relay and may not connect with the built-in public STUN server alone. Exchange codes only with people you trust; a code can be used to attempt a connection to your browser.
