/**
 * Discord adapter.
 *
 * Two responsibilities, both against the same tier config:
 * 1. Membership provider: periodically fetches guild members and maps the
 *    Discord role ids declared in each tier's sources.discord.roleId to
 *    that tier, pushing the snapshot into the access engine.
 * 2. Command listener: hears "open" (message or /open) in the configured
 *    channel and calls service.requestOpen().
 *
 * Member ids are namespaced as "discord:<userId>".
 */

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
} = require("discord.js");

const RELOAD_INTERVAL_MS = 1000 * 60 * 60; // hourly

function memberId(userId) {
  return `discord:${userId}`;
}

function startDiscordAdapter({ service }) {
  const token = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_CHANNEL_ID;
  const guildId = process.env.DISCORD_GUILD_ID;

  if (!token) {
    console.log(">>> [discord] DISCORD_BOT_TOKEN not set, adapter disabled");
    return null;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
    ],
  });

  async function reloadMemberships() {
    if (!guildId) {
      console.warn(
        ">>> [discord] DISCORD_GUILD_ID not set; cannot load role memberships",
      );
      return;
    }
    try {
      const guild = await client.guilds.fetch(guildId);
      const members = await guild.members.fetch();
      const roleToTier = {};
      for (const tier of service.access.tiers) {
        const roleId = tier.sources?.discord?.roleId;
        if (roleId) roleToTier[roleId] = tier.name;
      }

      const memberships = new Map();
      for (const [, member] of members) {
        if (member.user.bot) continue;
        const tierNames = member.roles.cache
          .map((role) => roleToTier[role.id])
          .filter(Boolean);
        if (tierNames.length === 0) continue;
        memberships.set(memberId(member.user.id), {
          displayName:
            member.displayName || member.user.globalName || member.user.username,
          avatar: member.displayAvatarURL?.() || null,
          tierNames,
        });
      }
      service.access.setMemberships("discord", memberships);
    } catch (error) {
      console.error(">>> [discord] Failed to reload memberships:", error.message);
    }
  }

  async function handleOpenRequest(userId, reply) {
    const result = service.requestOpen(memberId(userId), "discord");
    if (result.granted) {
      await reply(
        `🚪 Door opening for ${result.displayName}! (${result.tier.description})`,
      );
    } else if (result.tiers) {
      await reply(`No access at this time. ${result.reason}`);
    } else {
      await reply(
        "You don't have door access yet. Ask an admin to grant you a member role.",
      );
    }
  }

  client.on("messageCreate", async (message) => {
    if (message.author.bot) return;
    if (channelId && message.channelId !== channelId) return;
    if (message.content.toLowerCase().trim() !== "open") return;
    try {
      await handleOpenRequest(message.author.id, (text) => message.reply(text));
    } catch (error) {
      console.error(">>> [discord] Error handling message:", error);
    }
  });

  client.on("interactionCreate", async (interaction) => {
    if (!interaction.isCommand() || interaction.commandName !== "open") return;
    if (channelId && interaction.channelId !== channelId) {
      return interaction.reply({
        content: "This bot can only be used in a specific channel!",
        ephemeral: true,
      });
    }
    try {
      await handleOpenRequest(interaction.user.id, (text) =>
        interaction.reply(text),
      );
    } catch (error) {
      console.error(">>> [discord] Error handling interaction:", error);
      if (!interaction.replied && !interaction.deferred) {
        await interaction
          .reply({ content: "Error processing your command!", ephemeral: true })
          .catch(console.error);
      }
    }
  });

  client.once("ready", async () => {
    console.log(`>>> [discord] ${client.user.tag} is online`);
    try {
      const rest = new REST({ version: "10" }).setToken(token);
      await rest.put(Routes.applicationCommands(client.user.id), {
        body: [
          new SlashCommandBuilder()
            .setName("open")
            .setDescription("Opens the door")
            .toJSON(),
        ],
      });
    } catch (error) {
      console.error(">>> [discord] Error registering commands:", error);
    }
    await reloadMemberships();
    setInterval(reloadMemberships, RELOAD_INTERVAL_MS);
  });

  client.login(token);

  return {
    name: "discord",
    reloadMemberships,
    /** Post a message in the door channel (used by other channels, e.g.
     *  citizen wallet opens, to notify the community). */
    async notify(text) {
      const channel = client.channels.cache.get(channelId);
      if (channel) await channel.send(text);
    },
  };
}

module.exports = { startDiscordAdapter };
