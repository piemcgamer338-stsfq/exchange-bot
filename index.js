require('dotenv').config();
const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, Client, EmbedBuilder,
  GatewayIntentBits, PermissionFlagsBits, StringSelectMenuBuilder
} = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });
const dataDir = path.join(__dirname, '..', 'data');
const configFile = path.join(dataDir, 'config.json');
const sessions = new Map();

const emptyConfig = () => ({ categoryId: null, logsChannelId: null, ownerId: null, counter: 0, roles: { I2C: null, C2I: null, C2C: null }, tickets: {} });
function readConfig() {
  try { return { ...emptyConfig(), ...JSON.parse(fs.readFileSync(configFile, 'utf8')) }; }
  catch { return emptyConfig(); }
}
function saveConfig(value) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(configFile, JSON.stringify(value, null, 2)); }
let config = readConfig();

const FIAT_APPS = {
  INR: ['Google Pay', 'Paytm', 'PhonePe', 'Dhani', 'Nye', 'Fampay'],
  PAYPAL: [], NPR: [], CRYPTO: []
};
const CRYPTOS = ['LTC', 'SOL', 'BTC', 'USDT', 'POL', 'ETH'];
const STAFF_ENV = (process.env.STAFF_ROLE_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
const terms = () => process.env.TOS_CHANNEL_ID ? `<#${process.env.TOS_CHANNEL_ID}>` : 'the server terms and conditions';

function isStaff(member) {
  return member.permissions.has(PermissionFlagsBits.Administrator) || member.id === config.ownerId || STAFF_ENV.some(id => member.roles.cache.has(id)) || Object.values(config.roles).filter(Boolean).some(id => member.roles.cache.has(id));
}
function visibleOnly(userId) { return { ephemeral: true, allowedMentions: { users: [userId] } }; }
function title(text) { return new EmbedBuilder().setColor(0x5865F2).setTitle(text); }
function select(customId, placeholder, choices) {
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).addOptions(choices.map(x => ({ label: x, value: x }))));
}
function kindOf(s) { return s.sending === 'CRYPTO' ? (s.receiving === 'CRYPTO' ? 'C2C' : 'C2I') : 'I2C'; }
function sendingCurrency(s) { return s.sending === 'CRYPTO' ? s.sendCrypto : s.sending; }
function sessionEmbed(s) {
  const send = `${s.amount || '0'} ${sendingCurrency(s) || s.sending}`;
  return title('Deal Saved!').addFields(
    { name: 'Sending', value: send, inline: true },
    { name: 'Receiving', value: s.receiving || '—', inline: true },
    { name: 'Via', value: s.paymentApp || 'Direct transfer', inline: true },
    { name: 'Amount', value: send, inline: true },
    { name: 'Will Receive', value: 'Calculated by the exchanger', inline: true },
    { name: 'Crypto Type', value: s.crypto || '—', inline: true }
  );
}
function keypad(s) {
  const nums = ['1','2','3','4','5','6','7','8','9','.','0'];
  const rows = [];
  for (let i = 0; i < 9; i += 3) rows.push(new ActionRowBuilder().addComponents(...nums.slice(i,i+3).map(n => new ButtonBuilder().setCustomId(`amount:${n}`).setLabel(n).setStyle(ButtonStyle.Secondary))));
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('amount:.').setLabel('.').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('amount:0').setLabel('0').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('amount:back').setLabel('⌫').setStyle(ButtonStyle.Danger)
  ));
  rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('amount:confirm').setLabel('Confirm').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('amount:clear').setLabel('Clear').setStyle(ButtonStyle.Danger)));
  return rows;
}
function amountEmbed(s) { return title('Specify Payment Amount').setDescription(`**Amount Sending: \`${s.amount || '0'}\` ${sendingCurrency(s)}**\n\nUse the buttons below to enter the amount.\n\nClick **Confirm** when finished · Max 10 digits`); }

async function makeTicket(interaction, s) {
  if (!config.categoryId) throw new Error('The staff has not configured a ticket category yet.');
  const guild = interaction.guild;
  const category = await guild.channels.fetch(config.categoryId).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) throw new Error('The configured ticket category no longer exists.');
  config.counter += 1; saveConfig(config);
  const kind = kindOf(s), name = `${kind}-${config.counter}`;
  const staffRoles = [...new Set([...STAFF_ENV, ...Object.values(config.roles).filter(Boolean)])];
  const permissionOverwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory] },
    ...staffRoles.map(id => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }))
  ];
  const channel = await guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites });
  config.tickets[channel.id] = { ownerId: interaction.user.id, claimedBy: null, kind, amount: `${s.amount} ${sendingCurrency(s)}` };
  saveConfig(config);
  const roleId = config.roles[kind];
  await channel.send({ content: `${interaction.user} | Read Our ToS ${terms()}\nOur Exchangers Will Be With You Soon.${roleId ? `\n<@&${roleId}>` : ''}`, allowedMentions: { users: [interaction.user.id], roles: roleId ? [roleId] : [] } });
  const summary = title('Exchange Summary').addFields(
    { name: 'Deal Amount', value: `${s.amount} ${sendingCurrency(s)}`, inline: true },
    { name: 'User Receiving', value: s.receiving === 'CRYPTO' ? `Crypto (${s.crypto})` : s.receiving, inline: true },
    { name: 'Type', value: kind, inline: true },
    { name: 'Fee', value: kind === 'C2C' ? '3%' : 'None', inline: true },
    { name: 'Receiving Amount', value: 'Calculated by the exchanger', inline: true },
    { name: 'Payment App', value: s.paymentApp || 'Direct transfer', inline: true }
  );
  const ticketButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:close').setLabel('Close Ticket').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket:claim').setLabel('Claim Ticket').setStyle(ButtonStyle.Primary)
  );
  await channel.send({ embeds: [summary], components: [ticketButtons] });
  await channel.send({ embeds: [title('Safety Notice').setDescription('For your safety, always complete transactions within your ticket, where funds are securely held for both parties.\n\nWe are not responsible for any losses or scams resulting from transactions conducted outside the ticket system.\n\nAnyone asking you to move the trade outside the ticket is very likely attempting to scam you.')] });
  return channel;
}

client.once('ready', () => console.log(`Winter MM & Exchange is ready as ${client.user.tag}`));

client.on('messageCreate', async message => {
  if (message.author.bot || !message.guild || !message.content.startsWith('.')) return;
  const [raw, ...args] = message.content.trim().split(/\s+/); const command = raw.slice(1).toLowerCase();
  if (command === 'exchcatogry') {
    if (!isStaff(message.member) && config.ownerId) return void message.reply('Only staff can configure the ticket category.');
    const id = (args[0] || '').replace(/\D/g, ''); const cat = await message.guild.channels.fetch(id).catch(() => null);
    if (!cat || cat.type !== ChannelType.GuildCategory) return void message.reply('Please provide a valid category ID.');
    config.categoryId = id; config.ownerId ||= message.author.id; saveConfig(config); return void message.reply(`Ticket category set to **${cat.name}**.`);
  }
  if (command === 'exchpanelsend') {
    if (!isStaff(message.member)) return void message.reply('Only staff can send the exchange panel.');
    const id = (args[0] || '').replace(/\D/g, ''); const target = id ? await message.guild.channels.fetch(id).catch(() => null) : message.channel;
    if (!target?.isTextBased()) return void message.reply('Choose a text channel.');
    const panel = title('Winter Ticket Panel').setDescription('## Winter Exchanges\nCreating a ticket means you accept our terms and conditions.\nWinter MM & Exch ~ Terms & Conditions\n\nClick on the buttons to interact.').addFields(
      { name: 'NOTE', value: 'Third-party payments are strictly prohibited.\nWe do not cover transaction fees.\nPreferring Wallet Payment (Eg. Dhani, Nye, MBK, Omni, Fampay, UPI LITE) etc.\n\nDo not pay more than the exchanger’s stated limit.\nDo not proceed until the exchanger has claimed and renamed the ticket.\nWe will not be liable or refund payments above an exchanger’s stated limit made directly without a middleman.' }
    );
    const buttons = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('panel:rates').setLabel('Rates').setStyle(ButtonStyle.Secondary), new ButtonBuilder().setCustomId('panel:create').setLabel('Create Ticket').setStyle(ButtonStyle.Primary));
    await target.send({ embeds: [panel], components: [buttons] }); return;
  }
  if (command === 'exchlogs') {
    if (!isStaff(message.member)) return void message.reply('Only staff can set the exchange logs channel.');
    const id = (args[0] || '').replace(/\D/g, ''); const target = await message.guild.channels.fetch(id).catch(() => null);
    if (!target?.isTextBased()) return void message.reply('Mention a valid text channel.');
    config.logsChannelId = target.id; saveConfig(config);
    return void message.reply(`Exchange completion logs will be sent to ${target}.`);
  }
  if (['i2c','c2i','c2c'].includes(command)) {
    if (!isStaff(message.member)) return void message.reply('Only staff can set ticket roles.');
    const id = (args[0] || '').replace(/\D/g, ''); const role = message.guild.roles.cache.get(id);
    if (!role) return void message.reply('Mention a valid role.');
    config.roles[command.toUpperCase()] = id; saveConfig(config); return void message.reply(`${command.toUpperCase()} role set to ${role}.`);
  }
  if (command === 'done') {
    if (!isStaff(message.member)) return void message.reply('Only staff can mark a deal as done.');
    const owner = message.channel.permissionOverwrites.cache.find(x => x.type === 1 && x.id !== client.user.id && x.id !== message.author.id && x.id !== message.guild.ownerId)?.id;
    const user = owner ? `<@${owner}>` : 'the customer';
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`done:accept:${owner || 'unknown'}`).setLabel('Accept').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(`done:decline:${owner || 'unknown'}`).setLabel('Decline').setStyle(ButtonStyle.Danger));
    return void message.channel.send({ content: `${user}, have you received your payment?`, components: [row] });
  }
});

client.on('interactionCreate', async interaction => {
  try {
    if (interaction.isButton()) {
      const [scope, action] = interaction.customId.split(':');
      if (scope === 'panel' && action === 'rates') return void interaction.reply({ ...visibleOnly(interaction.user.id), embeds: [title('Exchange Rates').setDescription(':INR: **INR Exchanges**\nINR To Crypto: ₹102/$ | Any Amount\nCrypto To INR: ₹99/$ | Any Amount\n\n:crypto: **Crypto Exchanges**\nCrypto To Crypto: 3% Fees\n\n:paypal: **PayPal Exchanges**\nPayPal To Crypto: €1 Fee (1–10 EUR) | 10% Fees (>10 EUR)\nCrypto To PayPal: €1 Fee\n\n:Nepal: **NPR Exchanges**\nNPR To Crypto: 165/$ | Any Amount\nCrypto To NPR: 150/$ | Any Amount')] });
      if (scope === 'panel' && action === 'create') { sessions.set(interaction.user.id, {}); return void interaction.reply({ ...visibleOnly(interaction.user.id), content: '💸 Select A Currency You Are **Sending:**', components: [select('flow:sending', 'Select Fiat Currency', ['INR', 'PAYPAL', 'NPR', 'CRYPTO'])] }); }
      if (scope === 'amount') {
        const s = sessions.get(interaction.user.id); if (!s) return void interaction.reply({ ...visibleOnly(interaction.user.id), content: 'This exchange session expired. Please start again.' });
        if (action === 'back') s.amount = (s.amount || '').slice(0, -1);
        else if (action === 'clear') s.amount = '';
        else if (action === 'confirm') { if (!s.amount || Number(s.amount) <= 0) return void interaction.reply({ ...visibleOnly(interaction.user.id), content: 'Enter a valid amount first.' }); return void interaction.update({ embeds: [sessionEmbed(s)], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('flow:ticketconfirm').setLabel('Accept').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('flow:cancel').setLabel('Cancel').setStyle(ButtonStyle.Danger))] }); }
        else if ((s.amount || '').replace('.', '').length < 10 && (action !== '.' || !(s.amount || '').includes('.'))) s.amount = (s.amount || '') + action;
        return void interaction.update({ embeds: [amountEmbed(s)], components: keypad(s) });
      }
      if (scope === 'flow' && action === 'cancel') { sessions.delete(interaction.user.id); return void interaction.update({ content: 'Exchange cancelled.', embeds: [], components: [] }); }
      if (scope === 'flow' && action === 'ticketconfirm') { const s = sessions.get(interaction.user.id); const channel = await makeTicket(interaction, s); sessions.delete(interaction.user.id); return void interaction.update({ content: `Your ticket has been created: ${channel}`, embeds: [], components: [] }); }
      if (scope === 'ticket') {
        if (!isStaff(interaction.member)) return void interaction.reply({ ...visibleOnly(interaction.user.id), content: 'Only staff can use ticket controls.' });
        if (action === 'claim') {
          const ticket = config.tickets[interaction.channel.id];
          if (ticket) { ticket.claimedBy = interaction.user.id; saveConfig(config); }
          await interaction.channel.send(`This Ticket Is Claimed by ${interaction.user}`);
          return void interaction.update({ components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket:close').setLabel('Close Ticket').setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId('ticket:claimed').setLabel(`Claimed by ${interaction.user.username}`).setStyle(ButtonStyle.Secondary).setDisabled(true))] });
        }
        if (action === 'close') { await interaction.reply('Ticket will be deleted in 5 seconds.'); return void setTimeout(() => interaction.channel.delete('Ticket closed by staff').catch(() => {}), 5000); }
      }
      if (scope === 'done') {
        const ownerId = interaction.customId.split(':')[2];
        if (ownerId !== interaction.user.id) return void interaction.reply({ ...visibleOnly(interaction.user.id), content: 'Only the ticket customer can answer this confirmation.' });
        const accepted = action === 'accept';
        if (accepted && config.logsChannelId) {
          const logChannel = await interaction.guild.channels.fetch(config.logsChannelId).catch(() => null);
          const ticket = config.tickets[interaction.channel.id] || {};
          if (logChannel?.isTextBased()) {
            const exchanger = ticket.claimedBy ? `<@${ticket.claimedBy}>` : 'Not recorded';
            await logChannel.send({ embeds: [title('Exchange Completed').setDescription(`• **Exchanger:** ${exchanger}\n• **Deal:** ${ticket.kind || 'EXCHANGE'}\n• **Amount:** ${ticket.amount || 'Not recorded'}\n• **Completed At:** <t:${Math.floor(Date.now() / 1000)}:R>\n\n**Client info has been hidden for privacy reasons.**`)] });
          }
        }
        return void interaction.update({ content: accepted ? '✅ Payment confirmed by the customer.' : '⚠️ Customer reported that payment was not received. Staff, please assist.', components: [] });
      }
    }
    if (interaction.isStringSelectMenu()) {
      const [scope, action] = interaction.customId.split(':'); if (scope !== 'flow') return;
      const s = sessions.get(interaction.user.id); if (!s) return void interaction.reply({ ...visibleOnly(interaction.user.id), content: 'This exchange session expired. Please start again.' });
      const value = interaction.values[0];
      if (action === 'sending') { s.sending = value; if (value === 'INR') return void interaction.update({ content: 'Select Payment Method', components: [select('flow:app', 'Select Payment Method', FIAT_APPS.INR)] }); if (value === 'CRYPTO') return void interaction.update({ content: 'Select the crypto you are sending', components: [select('flow:sendcrypto', 'Select Crypto', CRYPTOS)] }); return void interaction.update({ content: 'Select the currency you will be receiving', components: [select('flow:receiving', 'Select Receiving Currency', ['CRYPTO', 'INR', 'NPR'])] }); }
      if (action === 'app') { s.paymentApp = value; return void interaction.update({ content: 'Select the currency you will be receiving', components: [select('flow:receiving', 'Select Receiving Currency', ['CRYPTO', 'INR', 'NPR'])] }); }
      if (action === 'sendcrypto') { s.sendCrypto = value; return void interaction.update({ content: 'Select the currency you will be receiving', components: [select('flow:receiving', 'Select Receiving Currency', ['INR', 'PAYPAL', 'NPR', 'CRYPTO'])] }); }
      if (action === 'receiving') { s.receiving = value; if (value === 'CRYPTO') return void interaction.update({ content: 'Select the crypto you will be receiving', components: [select('flow:crypto', 'Select Crypto', CRYPTOS)] }); s.crypto = null; return void interaction.update({ embeds: [amountEmbed(s)], content: '', components: keypad(s) }); }
      if (action === 'crypto') { s.crypto = value; return void interaction.update({ embeds: [amountEmbed(s)], content: '', components: keypad(s) }); }
    }
  } catch (error) { console.error(error); if (interaction.deferred || interaction.replied) await interaction.followUp({ ...visibleOnly(interaction.user.id), content: `Could not complete that action: ${error.message}` }); else await interaction.reply({ ...visibleOnly(interaction.user.id), content: `Could not complete that action: ${error.message}` }); }
});

if (!process.env.DISCORD_TOKEN) console.error('DISCORD_TOKEN is missing. Add it to .env before starting the bot.');
else client.login(process.env.DISCORD_TOKEN);
