# lospec-bot-v4

A bot created for the Lospec Discord server, with the source made available for community contributions or for learning to make your own similar bot.

This is version 4, rewritten from the ground up to use the latest version of discord.js and node modules. 

Not all of the functionality from [version 3](https://github.com/lospec/lospec-discord-bot) has been ported over, and the bots are both run concurrently.

# Installation

## Download

1. [Fork](https://guides.github.com/activities/forking/#fork) this project on Github
2. Locally [clone](https://guides.github.com/activities/forking/#clone) from your fork.
3. In a the project working directory run `npm install` to download the required nodeJS modules
4. (Optional) [Configure](https://github.com/git-guides/git-remote#git-remote) your local git repo to have the original repository as `upstream` so you can directly [pull](https://github.com/git-guides/git-pull) from it

## API Key

Make sure you have a discord server set-up where you have admin permissions before following these steps
1. Enter the [Discord Developer Portal](https://discord.com/developers/applications) and create a `New Application`. This will be your testing application.
2. With the Application created, select the `Bot` tab from the left panel. Choose `Add bot`.
3. Under the username, there will be a section labelled `token`, copy this to your clipboard
4. Create a file called `.env` on the root of the project
5. Add `DISCORD_BOT_TOKEN=` to the file, then paste the token afterwards and save

## Data Storage

If you have access to a mongodb database, you can set it up to match the production database, or you instead use the local datastore option which just uses .json files.

### MongoDB Database

1. Create a MongoDB database
2. Download your certificate and save it to `ca-certificate.crt`
3. Add `MONGO_URI=` to the .env file with your connection string, and append `&tlsCAFile=ca-certificate.crt` to the end
4. Add `DB=LospecBotV4` to the .env file 
5. Run the bot and it will automatically create the necessary tables and documents and the appropriate values
6. Edit the documents to fill in any blank values
7. Reboot the bot

Please note, if you update these documents manually by editing them, you must reboot the bot immediately for the changes to be recognizes. The data is stored in memory and overwrites the document whenever it's changed.


### Local Datastore

If you don't have access to a mongodb database, or find it too confusing to set up (understandably), you can just use the local option:

1. Add `LOCAL_DATA_STORAGE=true` to the .env file
2. Run the bot, and it will automatically create a `./_data` folder and the necessary .json files
3. Edit the documents to fill in any blank values
4. Reboot the bot

Please note, if you update these files manually by editing them, you must reboot the bot immediately for the changes to be recognizes. The data is stored in memory and overwrites the file whenever it's changed.

## Running

To run the bot, run the command `npm start` from the command line from the project root. 

# Configuration

Everything the bot needs to be told — channel ids, prices, timings — lives in
the data stores rather than in code, and admins can read and change all of it
from discord with `/config`. The command is restricted to administrators, and
does not show up at all for anybody else.

| Command | |
| --- | --- |
| `/config list <store>` | everything in a store, with its current value |
| `/config get <store> <key>` | one value, in full |
| `/config set <store> <key> <value>` | change a value, or add a new one |
| `/config clear <store> <key>` | empty a value, as though it had never been set |

`/config set` guesses the type of what you type: `16` is stored as a number,
`true` as a boolean, `[1,2]` and `{"a":1}` as JSON, and anything else as text.
Long runs of digits are always kept as text, because discord ids are too big
for a javascript number to hold reliably. Use the `type` option to say
explicitly which you meant.

Changes take effect immediately — the stores are held in memory and the command
updates that copy as well as the database, so there is nothing to restart. That
is only true for changes made *through the command*: editing the database
directly still needs a reboot, because the bot will otherwise overwrite your
edit from memory the next time it writes.

## Status and crash reports

Set `statusThreadId` in the `config` store to a thread id and the bot posts
there every time it starts, saying how the previous run ended — restarted by
somebody, shut down cleanly, or killed without ever getting to tidy up.

```
/config set store:config key:statusThreadId value:<the thread id>
```

If it crashes it posts there too, with the error and the last few hundred lines
of console output attached as a file. Deaths that never reach a handler at all,
like running out of memory, cannot post anything themselves — those are noticed
by the next run instead, and reported when it comes back up.

`/restart` restarts the bot deliberately, and needs the Manage Server
permission. It relies on something outside the bot bringing the process back:
pm2, systemd, docker, whatever is running it.

# Popular posts

Any post that gets more than a set number of one reaction is forwarded to a
thread. Both values live in the `forward-data` store, and nothing is forwarded
until both are set:

```
/config set store:forward-data key:moreThanReactions value:<number>
/config set store:forward-data key:threadId value:<the thread's id or link>
```

`moreThanReactions` is the number to go *above*: with `5`, a post is forwarded
when it gets its 6th of the same reaction. The bot's own reactions count, the
same as in the number discord shows. Each post is only forwarded once, and
changes to either value apply immediately.

The first time both are set, the last 100 posts that already have enough
reactions are found and forwarded, oldest first. Discord's search does not
return reactions, so this reads back through the history of every channel and
public thread until it has 100, which can take a while on a large server. If the
bot restarts before it is done it starts over, without repeating any posts.
Changing the thread later does not do this again; to make it, use
`/config clear store:forward-data key:backfilledAt`.

Posts are only taken from channels that everybody who can see the thread can see
too, so nothing from staff channels, private threads or, unless the thread is in
one itself, age restricted channels ends up there. The bot needs to be able to
read a channel's message history, and to send messages in the thread.

# Auctions

Anything the bot can hold and hand over can be auctioned. An auction is posted
as an embed with a **Place Bid** button, runs for a few days, and then charges
the winner and pays the seller. Bids are only checked against your balance when
you make them - the winner pays at the end, and if they cannot, it falls to the
next highest bidder.

The bidding, the money, the messages and the timers live in `util/auctions.js`
and are the same for every kind. What is actually being sold is a handler
module per kind, listed in `TYPE_MODULES` at the top of that file:

| Kind | Handler | What is sold |
| --- | --- | --- |
| `lft` | `util/auction-lft.js` | a Lospec Funky Thingy, out of your inventory |
| `role` | `util/auction-role.js` | a discord role, off your account |
| `custom` | `util/auction-custom.js` | whatever a user says it is |

To add another kind, write a module with a default export implementing as much
of the handler contract as it needs - documented above `TYPE_MODULES` - and add
it to that list. Nothing else has to change.

An auction is run from its own post: **Place Bid** is on it, and that is the
whole of it. Once something is up it cannot be called off - it runs its course
and either sells or comes back. There is nothing to list either, because the
auctions are the posts in the thread.

Commands only exist where there is no post to put a button on:

| Command | |
| --- | --- |
| `/auction` | auction something of your own, from your post in the auction forum |
| `/role auction` | put a role you have up for auction |
| `/role give` | hand a role straight to somebody, free |
| `/role list` | the tradeable roles, and who has them |
| `/role tradeable` | admin: say whether a role can be traded at all |
| `/lft auction` | put one of your LFTs up in the marketplace |

## Role auctions

Only roles a moderator has marked tradeable can be bought and sold, and each of
them belongs to one person at a time. Putting one up takes it off you
immediately and gives it to whoever wins; if nobody bids, you get it back.

```
/role tradeable role:@Cool Person tradeable:True
```

The bot needs the Manage Roles permission, and one of its own roles has to sit
above the role in the list, or it cannot hand it out - `/role tradeable` says so
rather than accepting a role it cannot move. Roles discord manages itself, like
the booster role or a bot's own role, can never be traded.

A tradeable role that nobody holds goes up for auction by the treasury at one
pikzel. That covers the role of somebody who leaves the server - which the bot
notices as they go - as well as one that has just been marked tradeable, or one
whose owner left while the bot was down. The last of those is found by a sweep
that runs every half hour, because working out who holds a role means asking
discord for the whole member list.

## User run auctions

Anybody can auction anything they like from a post they started in the auction
forum:

```
/auction title:A commission starting_bid:50
```

The bot only handles the pikzels: it takes the bids, charges the winner and pays
the seller. **Sending whatever was sold is between the two of them** - the bot
says so on the auction and in the thread when it closes. How many auctions one
person may have running at once is `customMaxOpenPerUser`.

## Setting them up

| Store | Key | |
| --- | --- | --- |
| `lft-data` | `marketplaceThreadId` | the thread LFT auctions are posted in |
| `auction-data` | `roleAuctionThreadId` | the thread role auctions are posted in |
| `auction-data` | `customAuctionForumId` | the forum users may auction from, or a list of them |
| `auction-data` | `tradeableRoles` | which roles can be traded - set by `/role tradeable`, not by hand |

Auctions of a kind whose thread has not been set up are simply never posted, so
each kind can be turned on by itself. The rest of `auction-data` - how long
bidding runs for, minimum bids, how many auctions one person may have going,
whether unheld roles are relisted, how often to sweep - is listed with its
defaults at the top of `util/auction-config.js`, and every value can be changed
with `/config set store:auction-data`.

# Music

The bot plays songs into a voice channel from stations - Chill and Upbeat, and
any others made with `/music-create-station`.

| Command | |
| --- | --- |
| `/music join [station]` | bring the bot into your voice channel, playing a station (default: Chill) |
| `/music play <song>` | queue a song; requested songs play before the station carries on |
| `/music skip` | skip the song that is playing |
| `/music station <station>` | switch to another station |
| `/music volume <1-100>` | turn the music down (or back up) for everybody listening, until the bot leaves |
| `/music queue` | what is playing, the volume, and the songs requested after it |
| `/music list [station]` | a text file of every song on a station (default: all of them) |
| `/music stop` | stop playing and leave the voice channel |
| `/music-upload <station> [song] [link] [track] [name]` | add a song to a station, from a file or a chiptune.app/gifx.co link |
| `/music-delete <song>` | remove a song from its station for good |
| `/music-move <song> <station>` | move a song to another station |
| `/music-create-station <name>` | make a new, empty station |

Each song is announced in the voice channel's chat as it starts, as is the music
starting and stopping - and why, when it stops by itself. That chat
is the only place the music posts anything publicly - commands used elsewhere
get a reply only the person using them can see. The bot leaves a minute after
the last person does.

Songs can also be added from a message with files attached: right click it,
then Apps > **Add to music station**, and pick the station. Every song on the
message is added.

`/music-upload`, `/music-delete`, `/music-move`, `/music-create-station` and the
Apps command are only visible to administrators until they are given to other
roles or members under Server Settings > Integrations > Lospec Bot - each one
is granted separately.

Stations other than Chill and Upbeat are listed in `stations.json` beside the
songs, and every station option autocompletes, so a new station can be used
straight away without restarting the bot. There can be up to 25.

## Formats and volume

Songs are stored as mp3s. Other audio files (ogg, wav, flac, m4a and so on) are
converted with ffmpeg when they are added, and tracker modules (mod, xm, s3m,
it and the rest libopenmpt reads) are rendered with the WebAssembly build of
libopenmpt from the `chiptune3` package. Anything already on either station is
rejected, compared after conversion.

Game-music files - nsf, nsfe, spc, gbs, vgm/vgz, sid, GoatTracker 2 sng,
gsf/minigsf, usf/miniusf, mdx, midi and the rest - are rendered with [chip2mp3](https://github.com/skeddles/chip2mp3),
which runs the same emulators as chiptune.app (`util/chip-render.js`). A song plays
its intro and loop once, then fades out; songs under a minute repeat their loop up
to 3 times, as long as that stays within 2:30. A minigsf, miniusf or mdx needs its
gsflib, usflib or pdx attached to the same message. `track` picks a track of a
file that holds a whole soundtrack (an nsf, say), counting from 1.

`link` takes a chiptune.app share link or a gifx.co link. Files are only ever
downloaded from gifx.co, along with any library files they load; chiptune.app
itself is never contacted. A share link names the song by a hash of its file, so
it is looked up in an index of hashed collections kept privately on Spaces, split
by the id's first character, under
`music/chiptune-ids/` (put there with `node scripts/upload-chiptune-ids.js <folder>`);
a song that isn't indexed needs its gifx.co link instead.

Songs that can't be added are recorded privately on Spaces by
`util/music-misses.js`, so they can be tried again after the index grows or chip2mp3
learns a format: chiptune.app links that aren't indexed or can't be downloaded from
gifx.co, and files that aren't a supported format or don't render (those files are
kept under `music/misses/`). `node scripts/music-misses.js` lists them;
`get <folder>` downloads the kept files, and `done <key>...` clears entries.

A linked song is named from what the file says about itself, the same header
fields chiptune.app reads (`util/song-meta.js`): its title and game, or its title
and artist - for tracker modules, the artist credited in the instrument and
sample names - falling back to the file's path. `name` overrides it.

chip2mp3's repository is private, so the bot downloads its build from Spaces
(`music/bin/chip2mp3-<version>/`, uploaded with `node scripts/upload-chip2mp3.js <folder>`)
into `_bin` the first time it is needed, along with HVSC's `Songlengths.md5` for SID
lengths. `CHIP2MP3=<path>` uses a local build instead. `node scripts/render-chip.js
<file> <out.mp3> [--track N]` renders a file the same way, outside discord.

Every song's loudness is measured once and saved in `levels.json` next to the
stations, and the player turns each song up or down to the same loudness as it
plays, so the files themselves are never re-encoded. Quiet songs with loud
peaks are only turned up as far as a limiter can keep them from clipping. Songs
without a measurement - from before this existed, or put on the CDN by hand -
are measured in the background when the bot starts.

`/music volume` scales the whole session on top of that levelling, so songs
stay as loud as each other. The player sends discord raw audio and encodes it
itself (with `opusscript`), which is what lets a volume change take effect in
the middle of a song. It resets to 100% when the bot leaves.

## Where songs are kept

With `SPACES_KEY` and `SPACES_SECRET` in the .env, songs are kept on the CDN
under `music/<station>/` in the `lospec` bucket, so they are not part of the
repo and survive redeploys. The bot lists them when it starts. Without those,
songs are read from `./_music/<station>/` instead.

To add a whole folder of songs at once:

	node scripts/upload-music.js <chill|upbeat> <folder>

The voice connection uses `@discordjs/voice`, and audio is converted with the
ffmpeg binary that `ffmpeg-static` downloads on `npm install`.

# Dev

How to expand the bot with new functionality.

## Commands

Create a command that users can trigger

Add a file to the `./commands` folder with the following exports:
- `config` - an object containing the JSON configuration for a command
- `execute` - an async function that is called when the function is run (passes interaction as first argument)

### Subcommands

To create a command with subcommands (e.g. `/parent sub`), create a folder inside the `./commands` directory (e.g. `./commands/parent`). Then, create a JavaScript file for each subcommand (e.g. `./commands/parent/sub.js`).

Each subcommand file should have a default export which is an async function that is called when the subcommand is run. This function will receive the interaction object as its first argument.

The parent command (e.g. `parent` in `/parent sub`) should have a `config` export in a file named after the parent command directly in the `./commands` folder (e.g. `./commands/parent.js`). This file does not need an `execute` export if all functionality is handled by subcommands.

## Responses

Respond to a message that matches a filter

Add a file to the `./responses` folder with the following exports:
- `filter` - an async function that checks if the message should trigger a response
- `execute` - an async function that is called when the filter matches

## Autocompletes

Add an autocomplete that provides suggestions for command options.

Add a file to the `./autocompletes` folder with a default export async function that takes the interaction as its first argument. The function should return an array of choices, either as strings or as objects with `{ name, value }` properties. The loader will handle formatting and calling `interaction.respond()` with the results (up to 25 entries).

Autocompletes are loaded automatically from the `autocompletes` folder, similar to commands. You can use the same autocomplete in multiple commands by referencing its name.

To use an autocomplete in a command, set the `autocomplete` property to `true` in the command option config, and make sure there is a corresponding autocomplete where the file name matches the option name.

## Data Storage

To run the bot, you must have set up one of the two data storage options, explained above. Both options have identical APIs.

First you must import the appropriate document from the data module:

`import {CONFIG} from '../data.js';`

Modules that use a lot of properties should be set up with their own data store, which is defined in the data module:

`export const MYDATAMODULENAME = new Data('my-data-module-slug');`

### Methods

- **.get(** `<string>` key **)** - Get the value associated with the provided key
- **.set(** `<string>` key, `<any>` value **)** - Set the value of the provided key to the provided value
- **.keys()** - List the names of every value in the data store
- **.assert(** `<string>` key, `<bool>` required *[optional]* **)** (async) - Ensure a value exists in the data store, and if not, create a blank value and throw an error (unless required is set to false). Must be awaited. This gives the developer a place to enter the value manually. This should only be used in the top level of a file, so commands will not be loaded if the assertion fails.