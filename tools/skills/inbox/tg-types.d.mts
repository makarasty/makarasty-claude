export type TgUser = {
    id: number;
    is_bot?: boolean;
    first_name?: string;
    last_name?: string;
    username?: string;
};
export type TgChat = {
    id: number;
    type?: string;
    title?: string;
    username?: string;
    first_name?: string;
};
export type TgEntity = {
    type: string;
    offset: number;
    length: number;
    url?: string;
};
export type TgPhotoSize = {
    file_id: string;
    file_unique_id: string;
    width: number;
    height: number;
    file_size?: number;
};
export type TgFile = {
    file_id: string;
    file_unique_id?: string;
    file_name?: string;
    mime_type?: string;
    file_size?: number;
    duration?: number;
    width?: number;
    height?: number;
    thumbnail?: TgPhotoSize;
    thumb?: TgPhotoSize;
    title?: string;
    performer?: string;
};
export type TgSticker = TgFile & {
    type?: string;
    is_animated?: boolean;
    is_video?: boolean;
    emoji?: string;
    set_name?: string;
};
export type TgLocation = {
    latitude: number;
    longitude: number;
    horizontal_accuracy?: number;
    live_period?: number;
};
export type TgVenue = {
    location: TgLocation;
    title: string;
    address: string;
    foursquare_id?: string;
};
export type TgContact = {
    phone_number: string;
    first_name: string;
    last_name?: string;
    user_id?: number;
};
export type TgPollOption = {
    text: string;
    voter_count?: number;
};
export type TgPoll = {
    id?: string;
    question: string;
    options: TgPollOption[];
    type?: string;
    is_anonymous?: boolean;
    allows_multiple_answers?: boolean;
    correct_option_id?: number;
};
export type TgDice = {
    emoji: string;
    value: number;
};
export type TgOrigin = {
    type: string;
    date?: number;
    sender_user?: TgUser;
    sender_user_name?: string;
    sender_chat?: TgChat;
    chat?: TgChat;
    title?: string;
    author_signature?: string;
};
export type TgQuote = {
    text: string;
    position?: number;
    is_manual?: boolean;
};
/** The media and content fields a message can carry; the same on a message, a replied-to message and an external reply. */
export type TgContent = {
    text?: string;
    caption?: string;
    entities?: TgEntity[];
    caption_entities?: TgEntity[];
    photo?: TgPhotoSize[];
    document?: TgFile;
    voice?: TgFile;
    audio?: TgFile;
    video?: TgFile;
    video_note?: TgFile;
    animation?: TgFile;
    sticker?: TgSticker;
    location?: TgLocation;
    venue?: TgVenue;
    contact?: TgContact;
    poll?: TgPoll;
    dice?: TgDice;
};
export type TgExternalReply = TgContent & {
    origin?: TgOrigin;
    chat?: TgChat;
    message_id?: number;
};
export type TgMessage = TgContent & {
    message_id: number;
    date?: number;
    edit_date?: number;
    chat: TgChat;
    from?: TgUser;
    forward_origin?: TgOrigin;
    reply_to_message?: TgMessage;
    quote?: TgQuote;
    external_reply?: TgExternalReply;
    media_group_id?: string;
    via_bot?: TgUser;
    sender_chat?: TgChat;
};
export type TgReaction = {
    type: string;
    emoji?: string;
    custom_emoji_id?: string;
};
export type TgReactionUpdate = {
    chat: TgChat;
    message_id: number;
    user?: TgUser;
    date?: number;
    old_reaction?: TgReaction[];
    new_reaction?: TgReaction[];
};
export type TgUpdate = {
    update_id: number;
    message?: TgMessage;
    edited_message?: TgMessage;
    message_reaction?: TgReactionUpdate;
    callback_query?: {
        id: string;
        from: TgUser;
        data?: string;
        message?: TgMessage;
    };
};
/** One file of a message, as Telegram names it; `path` is where it was saved, `note` why it was not. */
export type MediaKind = 'photo' | 'document' | 'voice' | 'audio' | 'video' | 'video_note' | 'animation' | 'sticker' | 'thumbnail';
export type MediaRef = {
    kind: MediaKind;
    fileId: string;
    name: string;
    mime?: string;
    size?: number;
    width?: number;
    height?: number;
    duration?: number;
    of?: string;
    path?: string;
    note?: string;
    transcript?: string;
};
/** A message in one shape whatever it carried. `facts`: location, contact, poll, dice, sticker emoji and every other thing
 *  that is not text or a file, as plain lines. */
export type Replied = {
    messageId: number;
    from: 'bot' | 'owner' | 'other' | 'external';
    text: string;
    media: MediaRef[];
    facts: string[];
    quote?: string;
};
export type Inbound = {
    messageId: number;
    updateId: number;
    at: number;
    edited: boolean;
    text: string;
    links: string[];
    media: MediaRef[];
    facts: string[];
    forward?: string;
    reply?: Replied;
    mediaGroupId?: string;
};
/** A file in telegram/inbound/: the update as the poller saved it, and what the headless turn did with it. `text` and
 *  `message_id` are the older fields (a runner that knows nothing of `raw` still answers). */
export type About = {
    item: string;
    short: string;
    answered?: boolean;
};
export type InboundFile = {
    id: number;
    text: string;
    message_id: number;
    at: number;
    about?: About;
    kind?: 'message' | 'edit' | 'reaction';
    raw?: TgMessage;
    reaction?: TgReactionUpdate;
    taken?: number;
    done?: number;
    fails?: number;
    until?: number;
    reply?: {
        html: string;
        to: number;
    };
};
/** A line of telegram/log.jsonl: everything said in the chat, newest last. `id` is Telegram's message id (0: not sent for real). */
export type LogLine = {
    dir: 'in' | 'out';
    id: number;
    at: number;
    text: string;
    kind?: string;
    files?: string[];
    edited?: boolean;
    replyTo?: number;
};
