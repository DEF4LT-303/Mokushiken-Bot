import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { getPm2Stats } from '../services/systemService.js';
import { buildPm2Embed } from '../services/embedBuilder.js';
import { ensureServerOwner } from '../utils/permissions.js';
import { config } from '../config.js';
import os from 'node:os';

export const data = new SlashCommandBuilder()
  .setName('pm2')
  .setDescription('List PM2 managed processes and runtime health (Server Owner only)')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

export async function execute(interaction) {
  if (!(await ensureServerOwner(interaction))) return;

  await interaction.deferReply({ ephemeral: true });

  const serverName = config.serverName || os.hostname();

  try {
    const pm2Info = await getPm2Stats();
    const embed = buildPm2Embed(serverName, pm2Info);
    return interaction.editReply({ embeds: [embed] });
  } catch (err) {
    console.error('[Command: /pm2] Error:', err);
    return interaction.editReply(`❌ Failed to retrieve PM2 information: ${err.message}`);
  }
}
