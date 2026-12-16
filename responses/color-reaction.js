// Reacts with a square of the color when a message mentions a hex code.
//
// Works on #fff and #A8F342 style codes. Each square is uploaded as an emoji
// belonging to the bot itself (not the server, so no emoji slot is used), put
// on the message as a reaction, then deleted. Discord keeps showing a reaction
// after its emoji is gone.

import { PNG } from 'pngjs';
import client from '../client.js';
import { withLock } from '../util/lock.js';

const MAX_COLORS_PER_MESSAGE = 20; //discord allows 20 different reactions on a message
const EMOJI_SIZE = 64;
const EMOJI_NAME_PREFIX = 'hex_';

//the characters ruled out in front skip links (page#fff, /#fff), html entities
//(&#123;) and channel mentions (<#123>)
const COLOR_PATTERN = /(?<![\w/#&<])#([0-9a-f]{6}|[0-9a-f]{3})(?!\w|-\w)/gi;


//the unique colors in a text, as 6 digit lowercase hex without the #
export function findColors (text) {
	const colors = [...(text || '').matchAll(COLOR_PATTERN)].map(([, hex]) => {
		hex = hex.toLowerCase();
		return hex.length === 3 ? [...hex].map(digit => digit + digit).join('') : hex;
	});
	return [...new Set(colors)].slice(0, MAX_COLORS_PER_MESSAGE);
}


export function colorSquare (hex) {
	const png = new PNG({width: EMOJI_SIZE, height: EMOJI_SIZE});
	const pixel = Buffer.from(hex + 'ff', 'hex');
	png.data.fill(pixel);
	return PNG.sync.write(png);
}


//discord.js 14.11 has no support for application emoji, so the api is called directly
const emojiRoute = () => `/applications/${client.application.id}/emojis`;

async function reactWithColor (message, hex) {
	const emoji = await client.rest.post(emojiRoute(), {body: {
		name: EMOJI_NAME_PREFIX + hex,
		image: 'data:image/png;base64,' + colorSquare(hex).toString('base64'),
	}});

	try {await message.react(`<:${emoji.name}:${emoji.id}>`);}
	finally {await client.rest.delete(`${emojiRoute()}/${emoji.id}`);}
}


//squares left behind if the bot stopped before deleting them. they would block
//the same color from being made again, as emoji names have to be unique
async function deleteLeftovers () {
	const {items} = await client.rest.get(emojiRoute());
	for (const emoji of items) {
		if (emoji.name.startsWith(EMOJI_NAME_PREFIX)) await client.rest.delete(`${emojiRoute()}/${emoji.id}`);
	}
}


export const filter = async (message) => findColors(message.content).length > 0;


//one message at a time, so two people naming the same color at once don't both
//try to create the same emoji
const LOCK_KEY = 'color-reaction';

withLock(LOCK_KEY, deleteLeftovers)
	.catch(err => console.error('color-reaction: could not clear old emoji:', err.message));

export const execute = async (message) => withLock(LOCK_KEY, async () => {
	for (const hex of findColors(message.content)) {
		try {await reactWithColor(message, hex);}
		catch (err) {console.error('color-reaction: failed for #' + hex + ':', err.message);}
	}
});
