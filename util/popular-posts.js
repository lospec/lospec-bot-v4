// Forwards posts that got a lot of one reaction to a thread.
//
// Set up with `/config set store:forward-data` - see "Popular posts" in the
// README. Nothing is forwarded until both the thread and the number are set. The
// first time they are, the last posts that already qualify are forwarded too.

import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { setTimeout as sleep } from 'node:timers/promises';
import client from '../client.js';
import { FORWARD_DATA, FORWARDED_POSTS } from '../data.js';
import { onConfigChange } from './config-store.js';
import { withLock } from './lock.js';
import { findPopularPosts, isPopular } from './reaction-search.js';

const BACKFILL_COUNT = 100;
const RETRY_DELAY = 30 * 1000;
const MAX_ATTEMPTS = 10;
const MESSAGE_REFERENCE_FORWARD = 1;

//creates the keys blank if they are missing, so they show up in /config
await FORWARD_DATA.assert('threadId', 'moreThanReactions', 'backfilledAt', false);
await FORWARDED_POSTS.assert();


//null until both are set to something usable
export function forwardSettings () {
	const threadId = parseThreadId(FORWARD_DATA.get('threadId'));
	const moreThan = Number(FORWARD_DATA.get('moreThanReactions'));

	if (!threadId || !Number.isInteger(moreThan) || moreThan < 1) return null;
	return {threadId, moreThan};
}

//a link to the thread or a mention of it works as well as its id
function parseThreadId (value) {
	return String(value ?? '').match(/\d{15,}/g)?.at(-1) || null;
}


// Whether everybody who can see the destination can also see the source, so that
// nothing gets out of a private or age restricted channel by being forwarded.
export function canForwardFrom (source, destination) {
	if (source.type === ChannelType.PrivateThread) return false;

	const from = source.isThread() ? source.parent : source;
	const to = destination.isThread() ? destination.parent : destination;
	if (!from || !to || from.guild.id !== to.guild.id) return false;
	if (from.nsfw && !to.nsfw) return false;

	const canSee = (channel, role) => channel.permissionsFor(role).has(PermissionFlagsBits.ViewChannel);
	const {everyone, cache: roles} = from.guild.roles;

	if (canSee(from, everyone)) return true;
	if (canSee(to, everyone)) return false;
	return roles.every(role => !canSee(to, role) || canSee(from, role));
}


async function getDestination (threadId) {
	const channel = await client.channels.fetch(threadId);
	if (!channel?.guild || !channel.isTextBased()) throw new Error('forward-data.threadId is not a thread in a server.');
	return channel;
}


//discord.js 14.11 predates forwarding, so the api is called directly
async function forward ({id, channelId}, threadId) {
	await client.rest.post('/channels/' + threadId + '/messages', {body: {
		message_reference: {type: MESSAGE_REFERENCE_FORWARD, message_id: id, channel_id: channelId},
	}});
	await FORWARDED_POSTS.set(id, threadId);
	console.log('forwarded popular post', id, 'from', channelId, 'to', threadId);
}


// Called when a message gets a reaction. One at a time, so reactions arriving
// together cannot forward the same post twice.
export async function forwardIfPopular (message) {
	return withLock('popular-posts', async () => {
		const settings = forwardSettings();
		if (!settings || message.channelId === settings.threadId) return;
		if (FORWARDED_POSTS.get(message.id)) return;

		const destination = await getDestination(settings.threadId);
		if (!canForwardFrom(message.channel, destination)) return;

		//counted from discord rather than the cache, which can miscount messages
		//that were sent before the bot started
		const current = await client.rest.get('/channels/' + message.channelId + '/messages/' + message.id);
		if (!isPopular(current, settings.moreThan)) return;

		await forward({id: message.id, channelId: message.channelId}, settings.threadId);
	});
}


// ------------------------------------------------ the posts from before setup

let settingsVersion = 0;
let backfilling = false;


//reads from the api, waiting out connection problems, as a search can take long
//enough to run into one. null means discord will not let the bot read this
async function read (path, query) {
	for (let attempt = 1; ; attempt++) {
		try {return await client.rest.get(path, {query: new URLSearchParams(query)});}
		catch (err) {
			if (err.status >= 400 && err.status < 500) {
				console.warn('popular posts: skipping', path, '-', err.message);
				return null;
			}
			if (attempt === MAX_ATTEMPTS) throw err;
			console.warn('popular posts: could not read', path, '-', err.message, '- trying again');
			await sleep(RETRY_DELAY);
		}
	}
}


async function backfill () {
	//started again from the top whenever a setting changes underneath it
	while (true) {
		const version = settingsVersion;
		const stillWanted = () => version === settingsVersion;
		const settings = forwardSettings();
		if (!settings || FORWARD_DATA.get('backfilledAt')) return;

		const destination = await getDestination(settings.threadId);
		const channels = destination.guild.channels.cache
			.filter(channel => !channel.isThread() && channel.id !== settings.threadId && canForwardFrom(channel, destination));

		console.log('popular posts: searching', channels.size, 'channels for the last', BACKFILL_COUNT, 'posts');
		const posts = await findPopularPosts({
			get: read,
			guildId: destination.guild.id,
			channels: [...channels.values()],
			skipThreadId: settings.threadId,
			moreThan: settings.moreThan,
			limit: BACKFILL_COUNT,
			stillWanted,
		});
		if (!posts) continue;

		console.log('popular posts: found', posts.length);
		let failed = 0;

		for (const post of posts) {
			if (!stillWanted()) break;
			await withLock('popular-posts', async () => {
				//already there, from a backfill that was interrupted or a new reaction
				if (FORWARDED_POSTS.get(post.id) === settings.threadId) return;
				try {await forward(post, settings.threadId);}
				catch (err) {
					failed++;
					console.error('popular posts: could not forward', post.id, 'from', post.channelId, '-', err.message);
				}
			});
		}
		if (!stillWanted()) continue;

		if (failed && failed === posts.length) throw new Error('None of the posts found could be forwarded.');
		await FORWARD_DATA.set('backfilledAt', new Date().toISOString());
		return;
	}
}


async function startBackfill () {
	if (backfilling) return;
	backfilling = true;
	try {await backfill();}
	catch (err) {console.error('popular posts: the search for earlier posts stopped:', err);}
	finally {backfilling = false;}
}


// Returns what the change means, which /config shows to whoever made it.
onConfigChange('forward-data', async () => {
	settingsVersion++;

	const threadId = parseThreadId(FORWARD_DATA.get('threadId'));
	if (!threadId) return 'Nothing is forwarded until `threadId` is set.';

	const settings = forwardSettings();
	if (!settings) return 'Nothing is forwarded until `moreThanReactions` is set to a whole number of 1 or more.';

	let destination;
	try {destination = await getDestination(threadId);}
	catch (err) {return 'The bot cannot find a thread with the id `' + threadId + '`. Nothing is forwarded until `threadId` is corrected.';}

	const needed = [
		PermissionFlagsBits.ViewChannel,
		destination.isThread() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages,
	];
	if (!destination.permissionsFor(client.user)?.has(needed))
		return 'The bot does not have permission to post in <#' + threadId + '>.';

	const which = 'posts with more than ' + settings.moreThan + ' of one reaction';
	if (FORWARD_DATA.get('backfilledAt')) return 'New ' + which + ' are forwarded to <#' + threadId + '>.';

	startBackfill();
	return 'New ' + which + ' are forwarded to <#' + threadId + '>. The last ' + BACKFILL_COUNT
		+ ' are being searched for now and will be forwarded there, oldest first. This can take a while.';
});


//carries on with a backfill the last run did not get to finish. this module is
//only loaded once the bot is ready
startBackfill();
