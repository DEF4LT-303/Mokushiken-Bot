import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getDatabaseStats } from '../services/databaseService.js';
import { buildDatabaseEmbed } from '../services/embedBuilder.js';
import { ensureServerOwner } from '../utils/permissions.js';
import { config } from '../config.js';
import os from 'node:os';

export const data = new SlashCommandBuilder()
  .setName('db')
  .setDescription('List databases with status, size and connections (Server Owner only)')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

export async function execute(interaction) {
  if (!(await ensureServerOwner(interaction))) return;

  await interaction.deferReply({ ephemeral: true });

  const serverName = config.serverName || os.hostname();

  try {
    const dbData = await getDatabaseStats({ useCache: false });
    const embed = buildDatabaseEmbed(serverName, dbData);
    return interaction.editReply({ embeds: [embed] });
  } catch (err) {
    console.error('[Command: /db] Error:', err);
    return interaction.editReply('❌ Failed to retrieve database information.');
  }
}
