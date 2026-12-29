import { forwardIfPopular, forwardSettings } from '../util/popular-posts.js';

// forwards a message to a thread once enough people gave it the same reaction
export const filter = async (reaction) => {
	const settings = forwardSettings();
	if (!settings || !reaction.message.guildId) return false;
	// the count is not known for messages from before the bot started
	return reaction.count === null || reaction.count > settings.moreThan;
}

export const execute = async (reaction) => forwardIfPopular(reaction.message);
