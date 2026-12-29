// Finds the most recent posts in a server that got enough reactions.
//
// Discord's message search leaves reactions out of its results, so the only way
// is to read back through the history of every channel and thread. They are read
// together, always continuing with whichever has the newest unread messages, so
// the search can stop as soon as it has enough posts instead of having to read
// everything first.
//
// Messages are read as raw api data rather than through discord.js, which would
// keep every one of them in memory.

import { ChannelType, MessageType } from 'discord.js';

const PAGE_SIZE = 100;
const DISCORD_EPOCH = 1420070400000n;

//the only kinds of message discord allows to be forwarded
const FORWARDABLE_TYPES = [
	MessageType.Default,
	MessageType.Reply,
	MessageType.ChatInputCommand,
	MessageType.ContextMenuCommand,
];

const CHANNELS_WITH_MESSAGES = [
	ChannelType.GuildText,
	ChannelType.GuildAnnouncement,
	ChannelType.GuildVoice,
	ChannelType.GuildStageVoice,
];

const CHANNELS_WITH_THREADS = [
	ChannelType.GuildText,
	ChannelType.GuildAnnouncement,
	ChannelType.GuildForum,
];


//message is raw api data, not a discord.js message
export function isPopular (message, moreThan) {
	if (!FORWARDABLE_TYPES.includes(message.type)) return false;
	if (message.poll || message.call || message.activity) return false;
	return (message.reactions || []).some(reaction => reaction.count > moreThan);
}


// Returns up to `limit` posts as {id, channelId}, oldest first, or null if
// stillWanted() turned false along the way.
//
// get(path, query) - reads from the api. returns null for anything the bot is
//                    not able to read, which is then left out
// channels         - {id, type, lastMessageId} of each channel to look in, along
//                    with its public threads
// skipThreadId     - a thread to leave out
export async function findPopularPosts ({get, guildId, channels, skipThreadId, moreThan, limit, stillWanted = () => true}) {
	const seenThreads = new Set([skipThreadId]);
	let found = [];
	let unread = [];

	//everything still to be read is kept as {newest, read}, where newest is the
	//highest message id that could still come out of it
	const addMessages = (channelId, newest) => {
		let before;
		const source = {
			newest: BigInt(newest || channelId),
			async read () {
				const page = await get('/channels/' + channelId + '/messages', {limit: PAGE_SIZE, ...(before && {before})});

				for (const message of page || [])
					if (isPopular(message, moreThan)) found.push({id: message.id, channelId});

				if (!page || page.length < PAGE_SIZE) return finish(source);
				before = page.at(-1).id;
				source.newest = BigInt(before);
			},
		};
		unread.push(source);
	};

	const addThreads = threads => {
		for (const thread of threads) {
			if (seenThreads.has(thread.id)) continue;
			seenThreads.add(thread.id);
			addMessages(thread.id, thread.last_message_id);
		}
	};

	//listed by when they were archived, which is never before their last message
	const addArchivedThreads = channelId => {
		let before;
		const source = {
			newest: idAt(Date.now()),
			async read () {
				const page = await get('/channels/' + channelId + '/threads/archived/public', {limit: PAGE_SIZE, ...(before && {before})});

				addThreads(page?.threads || []);

				if (!page?.has_more || !page.threads.length) return finish(source);
				before = page.threads.at(-1).thread_metadata.archive_timestamp;
				source.newest = idAt(Date.parse(before));
			},
		};
		unread.push(source);
	};

	const finish = source => {unread = unread.filter(other => other !== source);};

	const channelIds = new Set(channels.map(channel => channel.id));
	const active = await get('/guilds/' + guildId + '/threads/active');
	addThreads((active?.threads || []).filter(thread =>
		thread.type !== ChannelType.PrivateThread && channelIds.has(thread.parent_id)));

	for (const channel of channels) {
		if (CHANNELS_WITH_MESSAGES.includes(channel.type)) addMessages(channel.id, channel.lastMessageId);
		if (CHANNELS_WITH_THREADS.includes(channel.type)) addArchivedThreads(channel.id);
	}

	while (unread.length) {
		if (!stillWanted()) return null;

		const next = unread.reduce((newest, source) => source.newest > newest.newest ? source : newest);

		found = newestFirst(found).slice(0, limit);
		if (found.length === limit && BigInt(found.at(-1).id) >= next.newest) break;

		await next.read();
	}

	if (!stillWanted()) return null;
	return newestFirst(found).slice(0, limit).reverse();
}


function newestFirst (posts) {
	return posts.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? 1 : -1);
}


//the highest id something made at this time could have
function idAt (timestamp) {
	return ((BigInt(timestamp) + 1n - DISCORD_EPOCH) << 22n) - 1n;
}
