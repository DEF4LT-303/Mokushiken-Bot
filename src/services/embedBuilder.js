import { EmbedBuilder } from 'discord.js';
import {
  formatBytes,
  formatBitrate,
  formatDuration,
  generateProgressBar,
  getHealthStatus,
} from '../utils/formatters.js';
import { config } from '../config.js';

export function getPm2StatusEmoji(status) {
  switch (status?.toLowerCase()) {
    case 'online':
      return '🟢';
    case 'restarting':
    case 'launching':
      return '🟡';
    case 'stopping':
      return '🟠';
    case 'stopped':
    case 'errored':
      return '🔴';
    default:
      return '⚪';
  }
}

// Widths are kept to about 36 columns so tables do not wrap on mobile
const FIELD_LIMIT = 1024;

function fitName(name, width) {
  const clean = String(name || 'unnamed').replace(/`/g, "'");
  return clean.length > width ? `${clean.slice(0, width - 1)}…` : clean.padEnd(width);
}

function shortBytes(bytes) {
  if (bytes === null || bytes === undefined) return '-';
  const units = ['B', 'K', 'M', 'G', 'T'];
  let value = bytes;
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value < 10 && i > 0 ? value.toFixed(1) : Math.round(value)}${units[i]}`;
}

function shortDuration(seconds) {
  return formatDuration(seconds).split(' ')[0];
}

function shortCount(n) {
  if (n === null || n === undefined) return '-';
  return n >= 10000 ? `${Math.round(n / 1000)}k` : String(n);
}

/**
 * Wraps rows in a code block, dropping rows that would exceed the character limit.
 */
function codeTable(header, rows, limit = FIELD_LIMIT) {
  const build = (shown) => {
    const hidden = rows.length - shown;
    const lines = [header, ...rows.slice(0, shown)];
    if (hidden > 0) lines.push(`  …and ${hidden} more`);
    return `\`\`\`\n${lines.join('\n')}\n\`\`\``;
  };
  let shown = rows.length;
  while (shown > 0 && build(shown).length > limit) shown--;
  return build(shown);
}

function getPm2Symbol(status) {
  switch (status?.toLowerCase()) {
    case 'online':
      return '●';
    case 'restarting':
    case 'launching':
    case 'stopping':
      return '◐';
    case 'errored':
      return '✖';
    default:
      return '○';
  }
}

const PM2_HEADER = `  ${'NAME'.padEnd(13)} ${'CPU'.padStart(4)} ${'MEM'.padStart(5)} ${'UP'.padStart(4)} ${'↺'.padStart(3)}`;

export function formatPm2Process(proc, nameWidth = 13) {
  const prefix = `${getPm2Symbol(proc.status)} ${fitName(proc.name, nameWidth)}`;
  const restarts = shortCount(proc.restarts || 0).padStart(3);

  if (proc.status === 'online') {
    const cpu = `${Math.round(proc.cpu || 0)}%`.padStart(4);
    const mem = shortBytes(proc.memory || 0).padStart(5);
    const up = shortDuration(proc.uptimeSeconds || 0).padStart(4);
    return `${prefix} ${cpu} ${mem} ${up} ${restarts}`;
  }

  return `${prefix} ${String(proc.status).padEnd(15)} ${restarts}`;
}

// Problem processes come first so truncation never hides them
function sortProcesses(processes) {
  return [...processes].sort(
    (a, b) => Number(a.status === 'online') - Number(b.status === 'online')
  );
}

function downLine(processes) {
  const down = processes.filter((p) => p.status !== 'online');
  if (down.length === 0) return '';
  const listed = down
    .slice(0, 5)
    .map((p) => `${getPm2StatusEmoji(p.status)} **${String(p.name).slice(0, 30)}** ${p.status}`)
    .join(' · ');
  return down.length > 5 ? `${listed} · +${down.length - 5} more` : listed;
}

export function getPm2FieldTitle(pm2Data) {
  if (!pm2Data || !pm2Data.available) {
    return '🔄 PM2 Servers';
  }
  const processes = pm2Data.processes || [];
  if (processes.length === 0) {
    return '🔄 PM2 Servers (0 Apps)';
  }
  const onlineCount = processes.filter((p) => p.status === 'online').length;
  return `🔄 PM2 Servers (${onlineCount}/${processes.length} Online)`;
}

export function formatPm2Summary(pm2Data) {
  if (!pm2Data || !pm2Data.available) {
    return '⚠️ PM2 is inactive or not found.';
  }

  const processes = pm2Data.processes || [];
  if (processes.length === 0) {
    return '• No managed PM2 processes found.';
  }

  const warning = downLine(processes);
  const rows = sortProcesses(processes).map((p) => formatPm2Process(p));
  const table = codeTable(PM2_HEADER, rows, FIELD_LIMIT - (warning ? warning.length + 1 : 0));
  return warning ? `${warning}\n${table}` : table;
}

export function getDatabaseFieldTitle(dbData) {
  const engines = dbData?.engines || [];
  const online = engines.filter((e) => e.online).length;
  return `🗄️ Databases (${online}/${engines.length} Online)`;
}

export function formatDatabaseSummary(dbData, limit = FIELD_LIMIT) {
  const header = `  ${'NAME'.padEnd(20)} ${'SIZE'.padStart(6)} ${'CONN'.padStart(4)}`;
  const rows = [];

  for (const engine of dbData?.engines || []) {
    if (!engine.online) {
      rows.push(`✖ ${engine.label}: ${engine.error}`);
      continue;
    }
    const clients = engine.clients === null || engine.clients === undefined ? '' : ` · ${engine.clients} conn`;
    rows.push(`● ${engine.label} ${engine.version}${engine.engine === 'redis' ? '' : clients}`);

    if (engine.engine === 'redis') {
      rows.push(`  ${shortBytes(engine.memory)} used · ${shortCount(engine.keys)} keys${clients}`);
      continue;
    }
    if (engine.databases.length === 0) {
      rows.push('  (no matching databases)');
    }
    for (const db of engine.databases) {
      rows.push(
        `  ${fitName(db.name, 20)} ${shortBytes(db.size).padStart(6)} ${shortCount(db.connections).padStart(4)}`
      );
    }
  }

  return codeTable(header, rows, limit);
}

function meter(label, percent, detail = '') {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const filled = Math.round(clamped / 10);
  const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
  return `${label.padEnd(4)} ${bar} ${`${Math.round(clamped)}%`.padStart(4)} ${detail}`.trimEnd();
}

function formatResources(stats) {
  const usage = (used, total) => `${shortBytes(used)}/${shortBytes(total)}`;
  const lines = [
    meter('CPU', stats.cpu.usagePercent),
    meter('RAM', stats.memory.percent, usage(stats.memory.used, stats.memory.total)),
  ];
  if (stats.memory.swapTotal > 0) {
    lines.push(meter('SWAP', stats.memory.swapPercent, usage(stats.memory.swapUsed, stats.memory.swapTotal)));
  }
  lines.push(meter('DISK', stats.disk.percent, usage(stats.disk.used, stats.disk.total)));

  const cores = (stats.cpu.perCore || []).slice(0, 32);
  if (cores.length > 1) {
    const levels = '▁▂▃▄▅▆▇█';
    const spark = cores
      .map((load) => levels[Math.min(7, Math.max(0, Math.floor((load / 100) * 8)))])
      .join('');
    lines.push('', `Cores ${spark}`);
  }

  return `\`\`\`\n${lines.join('\n')}\n\`\`\``;
}

function formatNetwork(network) {
  return (
    `**Now** ⬇️ \`${formatBitrate(network.rxSec)}\` ⬆️ \`${formatBitrate(network.txSec)}\`\n` +
    `**Total** ⬇️ \`${formatBytes(network.totalRxBytes)}\` ⬆️ \`${formatBytes(network.totalTxBytes)}\``
  );
}

/**
 * Shared layout for the live monitor and the /status snapshot.
 */
function buildOverviewEmbed(title, stats, botPing, botAvatarUrl) {
  const health = getHealthStatus(
    stats.cpu.usagePercent,
    stats.memory.percent,
    stats.disk.percent
  );
  const pingDisplay =
    botPing !== null && botPing >= 0 ? `${Math.round(botPing)}ms` : 'n/a';

  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(health.color)
    .setDescription(
      `${health.emoji} **${health.label}** · updated <t:${Math.floor(Date.now() / 1000)}:R>\n` +
      `\`${stats.os.hostname}\` · ${stats.os.distro} ${stats.os.release} (${stats.os.arch})\n` +
      `${stats.hardware.model} · kernel ${stats.os.kernel}`
    );

  if (botAvatarUrl) {
    embed.setThumbnail(botAvatarUrl);
  }

  embed.addFields(
    {
      name: '⏱️ Uptime',
      value: `\`${formatDuration(stats.os.uptimeSeconds)}\`\nsince <t:${stats.os.bootTimestamp}:d>`,
      inline: true,
    },
    {
      name: '🤖 Bot',
      value: `\`${formatDuration(stats.os.botUptimeSeconds)}\`\nping ${pingDisplay}`,
      inline: true,
    },
    {
      name: '⚙️ Processes',
      value: `\`${stats.processes.total}\` total\n${stats.processes.running} running`,
      inline: true,
    },
    { name: '📈 Resources', value: formatResources(stats), inline: false },
    { name: getPm2FieldTitle(stats.pm2), value: formatPm2Summary(stats.pm2), inline: false }
  );

  if (stats.databases?.enabled) {
    embed.addFields({
      name: getDatabaseFieldTitle(stats.databases),
      value: formatDatabaseSummary(stats.databases),
      inline: false,
    });
  }

  embed.addFields({
    name: `🌐 Network (${stats.network.primaryIface})`,
    value: formatNetwork(stats.network),
    inline: false,
  });

  return embed.setTimestamp();
}

/**
 * Builds the primary live VPS monitoring embed.
 */
export function buildMonitorEmbed(stats, botPing = null, botAvatarUrl = null) {
  // The "🖥️ VPS Monitor" title prefix is how old monitor messages are found on restart
  return buildOverviewEmbed(`🖥️ VPS Monitor • ${stats.serverName}`, stats, botPing, botAvatarUrl)
    .setFooter({ text: `Auto-updates every ${config.checkInterval}s` });
}

/**
 * Builds the /status one-off command embed.
 */
export function buildStatusSnapshotEmbed(stats, botPing = null, botAvatarUrl = null) {
  return buildOverviewEmbed(`📊 System Snapshot • ${stats.serverName}`, stats, botPing, botAvatarUrl)
    .setFooter({ text: 'One-time system query' });
}

/**
 * Builds the /db database list embed.
 */
export function buildDatabaseEmbed(serverName, dbData) {
  const embed = new EmbedBuilder()
    .setTitle(`🗄️ Databases: ${serverName}`)
    .setColor(0x3498db)
    .setTimestamp();

  if (!dbData?.enabled) {
    return embed.setDescription('Database monitoring is off. Set `DB_ENGINES` in `.env` to enable it.');
  }

  const allOnline = dbData.engines.every((e) => e.online);
  return embed
    .setColor(allOnline ? 0x2ecc71 : 0xe74c3c)
    .setDescription(formatDatabaseSummary(dbData, 4096));
}

/**
 * Builds the /top process list embed.
 */
export function buildTopProcessesEmbed(serverName, processes, sortBy) {
  const embed = new EmbedBuilder()
    .setTitle(`⚙️ Top Processes (${sortBy.toUpperCase()}): ${serverName}`)
    .setColor(0x3498db)
    .setTimestamp();

  if (!processes || processes.length === 0) {
    embed.setDescription('No running processes reported.');
    return embed;
  }

  const tableHeader = '` PID    ` | ` CPU% ` | ` MEM% ` | ` Command            `\n';
  const rows = processes
    .map((p) => {
      const pid = String(p.pid).padEnd(6);
      const cpu = `${p.cpu.toFixed(1)}%`.padStart(5);
      const mem = `${p.mem.toFixed(1)}%`.padStart(5);
      const cmd = p.name.length > 20 ? `${p.name.slice(0, 17)}...` : p.name.padEnd(20);
      return `\`${pid}\` | \`${cpu}\` | \`${mem}\` | \`${cmd}\``;
    })
    .join('\n');

  embed.setDescription(`${tableHeader}${rows}`);
  return embed;
}

/**
 * Builds the /disk partition breakdown embed.
 */
export function buildDiskEmbed(serverName, disks) {
  const embed = new EmbedBuilder()
    .setTitle(`💾 Storage Partitions: ${serverName}`)
    .setColor(0x3498db)
    .setTimestamp();

  if (!disks || disks.length === 0) {
    embed.setDescription('No filesystem partitions detected.');
    return embed;
  }

  for (const disk of disks) {
    const free = Math.max(0, disk.size - disk.used);
    embed.addFields({
      name: `Mount: \`${disk.mount}\` (${disk.fs || disk.type || 'Storage'})`,
      value: `${generateProgressBar(disk.usePercent)}\n` +
        `• Used: **${formatBytes(disk.used)}** / **${formatBytes(disk.size)}**\n` +
        `• Available: **${formatBytes(free)}**`,
      inline: false,
    });
  }

  return embed;
}

/**
 * Builds the /network details embed.
 */
export function buildNetworkEmbed(serverName, ifaces) {
  const embed = new EmbedBuilder()
    .setTitle(`🌐 Network Interfaces: ${serverName}`)
    .setColor(0x3498db)
    .setTimestamp();

  if (!ifaces || ifaces.length === 0) {
    embed.setDescription('No network interfaces found.');
    return embed;
  }

  for (const iface of ifaces) {
    if (iface.internal) continue; // Skip loopback
    embed.addFields({
      name: `Interface: \`${iface.iface}\`${iface.speed ? ` (${iface.speed} Mbps)` : ''}`,
      value: `• **IPv4:** \`${iface.ip4 || 'N/A'}\`\n` +
        `• **MAC:** \`${iface.mac || 'N/A'}\`\n` +
        `• **Live Rates:** ⬇️ \`${formatBitrate(iface.rxSec)}\` | ⬆️ \`${formatBitrate(iface.txSec)}\`\n` +
        `• **Total Traffic:** ⬇️ \`${formatBytes(iface.rxBytes)}\` | ⬆️ \`${formatBytes(iface.txBytes)}\``,
      inline: false,
    });
  }

  return embed;
}

/**
 * Builds the /docker embed.
 */
export function buildDockerEmbed(serverName, dockerInfo) {
  const embed = new EmbedBuilder()
    .setTitle(`🐳 Docker Containers: ${serverName}`)
    .setColor(0x2496ed)
    .setTimestamp();

  if (!dockerInfo.available) {
    embed.setDescription('⚠️ Docker is not installed or the Docker daemon is not running.');
    return embed;
  }

  if (dockerInfo.containers.length === 0) {
    embed.setDescription('No Docker containers found.');
    return embed;
  }

  for (const c of dockerInfo.containers) {
    const isRunning = c.state === 'running';
    const statusEmoji = isRunning ? '🟢' : '⚪';
    embed.addFields({
      name: `${statusEmoji} ${c.name} (\`${c.id}\`)`,
      value: `• **Image:** \`${c.image}\`\n` +
        `• **State:** **${c.state}**\n` +
        `• **Status:** \`${c.status}\``,
      inline: false,
    });
  }

  return embed;
}

/**
 * Builds the /pm2 dedicated process list embed.
 */
export function buildPm2Embed(serverName, pm2Info) {
  const embed = new EmbedBuilder()
    .setTitle(`🔄 PM2 Process Manager: ${serverName}`)
    .setColor(0x2ecc71)
    .setTimestamp();

  if (!pm2Info || !pm2Info.available) {
    embed
      .setColor(0xe74c3c)
      .setDescription('⚠️ PM2 is not installed or the PM2 daemon is not running.');
    return embed;
  }

  const processes = pm2Info.processes || [];
  if (processes.length === 0) {
    embed.setDescription('No PM2 processes are currently managed.');
    return embed;
  }

  const onlineCount = processes.filter((p) => p.status === 'online').length;
  const offlineCount = processes.length - onlineCount;
  const embedColor =
    offlineCount === 0 ? 0x2ecc71 : onlineCount > 0 ? 0xf1c40f : 0xe74c3c;

  const summary = `**${onlineCount}/${processes.length} online**`;
  const warning = downLine(processes);
  const intro = warning ? `${summary}\n${warning}` : summary;

  // The command view has more room than the monitor field, so it also shows PM2 ids
  const rows = sortProcesses(processes).map(
    (p) => `${String(p.id ?? 0).padStart(2)} ${formatPm2Process(p)}`
  );

  return embed
    .setColor(embedColor)
    .setDescription(`${intro}\n${codeTable(`ID ${PM2_HEADER}`, rows, 4096 - intro.length - 1)}`);
}
