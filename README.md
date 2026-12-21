# Thirds

[Thirds](https://thirds.jaackson.cloud/) is a live rent splitter for three housemates. Everyone joins on their own phone and picks at the same time. No account, external service or build step is needed. The server uses Node's built-in SQLite support.

## Try it locally

Install Node.js 24 or newer. From this directory run

```sh
node server.js
```

Open http://127.0.0.1:3000/ and use dummy names for a test. No package installation is needed. Run `node --test` to check the solver, access controls, persistence and finalisation.

Start a real split on the shared HTTPS address. A link copied from localhost points to the recipient's own device.

## Self-hosting

Run a single Node process with a persistent local disk. Presence and pending requests live in memory. Allow POST requests to wait more than three seconds for a response.

1. To restrict who can start a split, put `CREATE_CODE=` followed by a long random value in a private `.env` file beside `compose.yaml`. Without a code anyone can create a split. Invited housemates only need their own links.
2. Run `docker compose up -d --build`. Check `curl http://127.0.0.1:3080/config` on the host.
3. Point a domain at the server and proxy HTTPS requests to that port. For example, with Caddy running on the host, replace the domain below with yours.

```caddyfile
thirds.example.com {
    reverse_proxy 127.0.0.1:3080
}
```

For a direct Node deployment, set `HOST`, `PORT`, `DB_FILE` and optionally `CREATE_CODE` in the service environment. The proxy port must match `PORT`.

## Using Thirds

- Set the total rent, payment period, three names and three distinct room labels. The person creating the split is the first participant.
- Send each of the other two people their own invitation privately. Opening it previews the invitation. Joining consumes it and creates a personal link. Each person should save their own personal link. Anyone with that link can act as that person. Only join your own invitation.
- Keep all three pages open and tap **I’m ready**. Use the separate **Undo** control if you need to change your status. When everyone is online and ready, a three-second countdown begins.
- Privately choose your favourite room at the prices shown. Select multiple rooms only when tied. Tap **Lock in** once. Others see your status, never your ballot. The 25-second target allows extra time with no automatic choice.
- The last lock either finds a match or starts a fresh countdown with new prices. If someone disconnects for about ten seconds, voting pauses. Reopen their personal link to resume. Already locked picks survive the interruption. If a device leaves the lobby before the first round it will need to ready up again.
- Review the final split together and use **Copy split** to share the amounts. A completed split is locked. To play again, open the home page and create another lobby.
- Existing completed splits from the earlier valuation version remain readable. Unfinished valuation sessions require a new lobby. No previous answers are converted into live votes.

## How prices move

Rent starts equally divided, including any spare cents. Thirds checks the six possible assignments and only assigns each person a room they picked. If multiple assignments work it draws one at random. Otherwise it moves rent from less popular rooms to more popular ones. The initial adjustment is about 5% of total rent. Steps get smaller when demand changes direction or the same prices recur. The triangle shows the current prices and up to 24 previous positions.

Room prices are nonnegative whole cents and always sum to the total. A match is not guaranteed if preferences never line up. Discuss a compromise if the same prices keep appearing.

## Storage and privacy

- Defaults are `HOST=127.0.0.1`, `PORT=3000` and `DB_FILE=./data/thirds.sqlite`. Compose uses the named volume `thirds_data` mounted at `/data`. Keep it when upgrading. Stop the service before copying the entire data directory for a simple offline backup.
- The SQLite database contains names, amounts, responses, results, unused invitations and hashes of personal access tokens. Server administrators can read the database. No automatic deletion is configured. Protect the data directory and backups. Avoid logging request bodies.
- Personal tokens live in URL fragments and are sent in POST bodies to the app. The browser remembers the last personal link and maps a claimed invite to that browser's new personal link. Use private devices. There is no email recovery. Losing a link and the original browser may require a fresh split.
- Keep the same public address for a household. The old hosted prototype is separate. The local fonts Bricolage Grotesque and DM Sans are distributed with their licences in the licenses directory.
