# Winter MM & Exchange

A Discord ticket/exchange bot built around the requested **Winter MM & Exchange** flow.

## Set up

1. Install [Node.js 18+](https://nodejs.org/), then run `npm install` in this folder.
2. Copy `.env.example` to `.env` and set `DISCORD_TOKEN`.
3. In the Discord Developer Portal, enable **Message Content Intent** for the bot.
4. Invite the bot with permissions to manage channels, send messages, embed links, and read message history.
5. Start it with `npm start`.

The first person to use `.exchcatogry <category ID>` becomes the bot owner. That person, Discord administrators, and members of `STAFF_ROLE_IDS` can use staff actions.

## Commands

| Command | Purpose |
| --- | --- |
| `.exchcatogry <category ID>` | Set the category where tickets are created. |
| `.exchpanelsend [#channel]` | Send the Winter Ticket Panel. Omit the channel to use the current one. |
| `.I2C <@role>` | Set the role pinged in INR → Crypto tickets. |
| `.C2I <@role>` | Set the role pinged in Crypto → INR tickets. |
| `.C2C <@role>` | Set the role pinged in Crypto → Crypto tickets. |
| `.done` | Send the customer payment-completion confirmation in a ticket. |

Ticket actions are performed with the buttons within the ticket. The bot stores its lightweight configuration and ticket counter in `data/config.json` automatically.
