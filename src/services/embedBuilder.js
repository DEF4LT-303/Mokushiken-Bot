import { EmbedBuilder } from 'discord.js';
import {
  formatBytes,
  formatBitrate,
  formatDuration,
  generateProgressBar,
  getHealthStatus,
} from '../utils/formatters.js';
import { config } from '../config.js';

const FIELD_LIMIT = 1024;
const DESC_LIMIT = 4096;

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

function cleanLabel(name, maxLen = 28) {
  const safe = String(name || 'unnamed').replace(/[`*\r\n]/g, '');
  return safe.length > maxLen ? `${safe.slice(0, maxLen - 1)}…` : safe;
}

function formatCount(n) {
  if (n === null || n === undefined) return '—';
  return Number(n).toLocaleString('en-US');
}

/**
 * Joins lines while staying within Discord's character limit, appending a summary
 * line when trailing entries are omitted.
 */
function fitLines(lines, limit = FIELD_LIMIT, moreTemplate = '> *…and {n} more*') {
  const build = (shown) => {
    const hidden = lines.length - shown;
    const slice = lines.slice(0, shown);
    if (hidden > 0) {
      slice.push(moreTemplate.replace('{n}', String(hidden)));
    }
    return slice.join('\n');
  };

  let shown = lines.length;
  while (shown > 0 && build(shown).length > limit) {
    shown--;
  }
  return build(shown);
}

// Problem processes come first so truncation never hides them
function sortProcesses(processes) {
  return [...processes].sort(
    (a, b) => Number(a.status === 'online') - Number(b.status === 'online')
  );
}

export function formatPm2Process(proc) {
  const emoji = getPm2StatusEmoji(proc.status);
  const name = cleanLabel(proc.name, 26);

  if (proc.status === 'online') {
    const cpuStr = `${(proc.cpu || 0).toFixed(1)}%`;
    const memStr = formatBytes(proc.memory || 0, 1);
    const upStr = formatDuration(proc.uptimeSeconds || 0);
    const restartStr = proc.restarts > 0 ? ` · ↺ \`${proc.restarts}\`` : '';
    return `> ${emoji} **${name}** — \`${cpuStr}\` CPU · \`${memStr}\` RAM · \`${upStr}\`${restartStr}`;
  }

  const statusLabel = String(proc.status || 'unknown').toUpperCase();
  return `> ${emoji} **${name}** — \`${statusLabel}\` · ↺ \`${proc.restarts || 0}\``;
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

export function formatPm2Summary(pm2Data, limit = FIELD_LIMIT) {
  if (!pm2Data || !pm2Data.available) {
    return '> ⚠️ PM2 is inactive or not found.';
  }

  const processes = pm2Data.processes || [];
  if (processes.length === 0) {
    return '> *No managed PM2 processes found.*';
  }

  const lines = sortProcesses(processes).map((p) => formatPm2Process(p));
  return fitLines(lines, limit, '> *…and {n} more processes*');
}

export function getDatabaseFieldTitle(dbData) {
  const engines = dbData?.engines || [];
  const online = engines.filter((e) => e.online).length;
  return `🗄️ Databases (${online}/${engines.length} Online)`;
}

function formatDatabaseEngineLines(engine) {
  const lines = [];
  if (!engine.online) {
    lines.push(`> 🔴 **${engine.label}** — \`${engine.error || 'offline'}\``);
    return lines;
  }

  const versionBadge = engine.version ? ` \`v${engine.version}\`` : '';
  const clientsPart =
    engine.clients !== null && engine.clients !== undefined
      ? ` · \`${formatCount(engine.clients)}\` conn`
      : '';

  if (engine.engine === 'redis') {
    lines.push(`> 🟢 **${engine.label}**${versionBadge}`);
    lines.push(
      `> ╰ **${formatBytes(engine.memory || 0, 1)}** RAM · \`${formatCount(engine.keys)}\` keys${clientsPart}`
    );
    return lines;
  }

  lines.push(`> 🟢 **${engine.label}**${versionBadge}${clientsPart}`);

  const dbs = engine.databases || [];
  if (dbs.length === 0) {
    lines.push('> ╰ *No matching databases*');
    return lines;
  }

  dbs.forEach((db, idx) => {
    const branch = idx === dbs.length - 1 ? '╰' : '├';
    const sizeStr =
      db.size !== null && db.size !== undefined ? formatBytes(db.size, 1) : '—';
    const connStr =
      db.connections !== null && db.connections !== undefined
        ? ` · \`${formatCount(db.connections)}\` conn`
        : '';
    lines.push(`> ${branch} \`${cleanLabel(db.name, 24)}\` — **${sizeStr}**${connStr}`);
  });

  return lines;
}

export function formatDatabaseSummary(dbData, limit = FIELD_LIMIT) {
  const engines = [...(dbData?.engines || [])].sort(
    (a, b) => Number(a.online) - Number(b.online)
  );
  if (engines.length === 0) {
    return '> *No database engines configured.*';
  }

  const lines = engines.flatMap((engine) => formatDatabaseEngineLines(engine));
  return fitLines(lines, limit, '> *…and {n} more entries*');
}

function buildCoreBarsText(perCore, compact = true) {
  if (!Array.isArray(perCore) || perCore.length === 0) return '';
  const cores = perCore.slice(0, 8);
  if (!compact || cores.length <= 4) {
    return cores
      .map((load, idx) => `\`Core ${idx}:\` ${generateProgressBar(load, 8)}`)
      .join('\n');
  }
  const pairs = [];
  for (let i = 0; i < cores.length; i += 2) {
    if (i + 1 < cores.length) {
      pairs.push(
        `\`C${i}:\` ${generateProgressBar(cores[i], 6)}  \`C${i + 1}:\` ${generateProgressBar(cores[i + 1], 6)}`
      );
    } else {
      pairs.push(`\`C${i}:\` ${generateProgressBar(cores[i], 6)}`);
    }
  }
  return pairs.join('\n');
}

/**
 * Builds the primary live VPS monitoring embed with the classic rich resource layout
 * and modern Discord-styled PM2 and database sections.
 */
export function buildMonitorEmbed(stats, botPing = null, botAvatarUrl = null) {
  const health = getHealthStatus(
    stats.cpu.usagePercent,
    stats.memory.percent,
    stats.disk.percent
  );

  const coreBarsText = buildCoreBarsText(stats.cpu.perCore, true);
  const pingDisplay =
    botPing !== null && botPing >= 0 ? `${Math.round(botPing)}ms` : 'Healthy';
  const nowSec = Math.floor(Date.now() / 1000);

  // The "🖥️ VPS Monitor" title prefix is how old monitor messages are found on restart
  const embed = new EmbedBuilder()
    .setTitle(`🖥️ VPS Monitor • ${stats.serverName}`)
    .setColor(health.color)
    .setDescription(
      `📍 **Host:** \`${stats.os.hostname}\` • **Hardware:** \`${stats.hardware.model}\`\n` +
      `🏷️ **OS:** \`${stats.os.distro} ${stats.os.release} (${stats.os.arch})\` • **Kernel:** \`${stats.os.kernel}\``
    );

  if (botAvatarUrl) {
    embed.setThumbnail(botAvatarUrl);
  }

  embed.addFields(
    {
      name: '⏱️ System Uptime',
      value: `\`${formatDuration(stats.os.uptimeSeconds)}\`\nBoot: <t:${stats.os.bootTimestamp}:d>`,
      inline: true,
    },
    {
      name: '🤖 Bot Status',
      value: `Uptime: \`${formatDuration(stats.os.botUptimeSeconds)}\`\nPing: \`${pingDisplay}\``,
      inline: true,
    },
    {
      name: '⚙️ Processes',
      value: `Total: \`${stats.processes.total}\`\nActive: \`${stats.processes.running}\``,
      inline: true,
    },
    {
      name: '🔥 CPU Load',
      value:
        `**Overall:** ${generateProgressBar(stats.cpu.usagePercent)}` +
        (coreBarsText ? `\n${coreBarsText}` : ''),
      inline: false,
    },
    {
      name: '🧠 Memory Utilization (RAM & Swap)',
      value:
        `**RAM:** ${generateProgressBar(stats.memory.percent)}\n` +
        `• **Used:** \`${formatBytes(stats.memory.used)}\` / \`${formatBytes(stats.memory.total)}\` • **Free:** \`${formatBytes(stats.memory.free)}\`\n` +
        `• **Buffers/Cache:** \`${formatBytes(stats.memory.buffCache)}\` • **Available:** \`${formatBytes(stats.memory.available)}\`\n` +
        `**Swap:** ${generateProgressBar(stats.memory.swapPercent)} (\`${formatBytes(stats.memory.swapUsed)}\` / \`${formatBytes(stats.memory.swapTotal)}\`)`,
      inline: false,
    },
    {
      name: '💾 Storage Distribution',
      value:
        `${generateProgressBar(stats.disk.percent)}\n` +
        `• **Used:** \`${formatBytes(stats.disk.used)}\` / \`${formatBytes(stats.disk.total)}\` • **Free:** \`${formatBytes(stats.disk.free)}\``,
      inline: false,
    },
    {
      name: getPm2FieldTitle(stats.pm2),
      value: formatPm2Summary(stats.pm2),
      inline: false,
    }
  );

  if (stats.databases?.enabled) {
    embed.addFields({
      name: getDatabaseFieldTitle(stats.databases),
      value: formatDatabaseSummary(stats.databases),
      inline: false,
    });
  }

  embed.addFields(
    {
      name: `🌐 Network Bandwidth (${stats.network.primaryIface})`,
      value:
        `• **Transfer Rates:** ⬇️ \`${formatBitrate(stats.network.rxSec)}\` | ⬆️ \`${formatBitrate(stats.network.txSec)}\`\n` +
        `• **Total Transferred:** ⬇️ \`${formatBytes(stats.network.totalRxBytes)}\` | ⬆️ \`${formatBytes(stats.network.totalTxBytes)}\``,
      inline: false,
    },
    {
      name: '⚡ System Diagnostics',
      value:
        `${health.emoji} **${health.label}** • Refreshed: <t:${nowSec}:R> (<t:${nowSec}:T>)`,
      inline: false,
    }
  );

  embed
    .setFooter({ text: `VPS Monitor • Auto-updates every ${config.checkInterval}s • Real-time metrics` })
    .setTimestamp();

  return embed;
}

/**
 * Builds the /status one-off command embed.
 */
export function buildStatusSnapshotEmbed(stats, botPing = null, botAvatarUrl = null) {
  const health = getHealthStatus(
    stats.cpu.usagePercent,
    stats.memory.percent,
    stats.disk.percent
  );

  const pingDisplay =
    botPing !== null && botPing >= 0 ? `${Math.round(botPing)}ms` : 'Healthy';
  const coreBarsText = buildCoreBarsText(stats.cpu.perCore, false);

  const embed = new EmbedBuilder()
    .setTitle(`📊 System Snapshot • ${stats.serverName}`)
    .setColor(health.color)
    .setDescription(
      `📍 **Platform:** \`${stats.os.distro} ${stats.os.release} (${stats.os.arch})\`\n` +
      `⚙️ **Kernel:** \`${stats.os.kernel}\` • **Hardware:** \`${stats.hardware.model}\`\n` +
      `⏳ **System Uptime:** \`${formatDuration(stats.os.uptimeSeconds)}\` • 🤖 **Bot Uptime:** \`${formatDuration(stats.os.botUptimeSeconds)}\``
    );

  if (botAvatarUrl) {
    embed.setThumbnail(botAvatarUrl);
  }

  embed.addFields(
    {
      name: '🔥 CPU Load',
      value:
        `**Overall:** ${generateProgressBar(stats.cpu.usagePercent)}` +
        (coreBarsText ? `\n${coreBarsText}` : ''),
      inline: false,
    },
    {
      name: '🧠 Memory (RAM)',
      value:
        `${generateProgressBar(stats.memory.percent)}\n` +
        `Used: **${formatBytes(stats.memory.used)}** / **${formatBytes(stats.memory.total)}**\n` +
        `Free: **${formatBytes(stats.memory.free)}**`,
      inline: true,
    },
    {
      name: '💾 Storage',
      value:
        `${generateProgressBar(stats.disk.percent)}\n` +
        `Used: **${formatBytes(stats.disk.used)}** / **${formatBytes(stats.disk.total)}**\n` +
        `Free: **${formatBytes(stats.disk.free)}**`,
      inline: true,
    },
    {
      name: getPm2FieldTitle(stats.pm2),
      value: formatPm2Summary(stats.pm2),
      inline: false,
    }
  );

  if (stats.databases?.enabled) {
    embed.addFields({
      name: getDatabaseFieldTitle(stats.databases),
      value: formatDatabaseSummary(stats.databases),
      inline: false,
    });
  }

  embed.addFields(
    {
      name: '🌐 Network Transfer',
      value:
        `Live: ⬇️ **${formatBitrate(stats.network.rxSec)}** | ⬆️ **${formatBitrate(stats.network.txSec)}**\n` +
        `Total: ⬇️ **${formatBytes(stats.network.totalRxBytes)}** | ⬆️ **${formatBytes(stats.network.totalTxBytes)}**`,
      inline: false,
    },
    {
      name: '⚡ Status',
      value: `${health.emoji} **${health.label}** • Ping: \`${pingDisplay}\``,
      inline: false,
    }
  );

  embed.setFooter({ text: 'One-time system query' }).setTimestamp();

  return embed;
}

/**
 * Builds the /db database list embed with dedicated engine cards.
 */
export function buildDatabaseEmbed(serverName, dbData) {
  const embed = new EmbedBuilder()
    .setTitle(`🗄️ Databases • ${serverName}`)
    .setColor(0x3498db)
    .setTimestamp();

  if (!dbData?.enabled) {
    return embed.setDescription(
      '> ⚠️ Database monitoring is off. Set `DB_ENGINES` in `.env` to enable it.'
    );
  }

  const engines = [...(dbData.engines || [])].sort(
    (a, b) => Number(a.online) - Number(b.online)
  );
  const onlineCount = engines.filter((e) => e.online).length;
  const offlineCount = engines.length - onlineCount;
  const embedColor =
    offlineCount === 0 ? 0x2ecc71 : onlineCount > 0 ? 0xf1c40f : 0xe74c3c;

  embed
    .setColor(embedColor)
    .setDescription(
      `🟢 **${onlineCount}** Online  •  🔴 **${offlineCount}** Offline  •  🗄️ **${engines.length}** Engine${engines.length === 1 ? '' : 's'}`
    );

  for (const engine of engines) {
    const statusDot = engine.online ? '🟢' : '🔴';
    const badge = engine.online
      ? engine.version
        ? `  \`v${engine.version}\``
        : ''
      : '  `OFFLINE`';

    let value;
    if (!engine.online) {
      value = `> ⚠️ **Status:** \`${engine.error || 'offline'}\``;
    } else if (engine.engine === 'redis') {
      const clientsStr =
        engine.clients !== null && engine.clients !== undefined
          ? ` · **Clients:** \`${formatCount(engine.clients)}\``
          : '';
      value = `> **Memory:** \`${formatBytes(engine.memory || 0, 1)}\` · **Keys:** \`${formatCount(engine.keys)}\`${clientsStr}`;
    } else {
      const lines = [];
      if (engine.clients !== null && engine.clients !== undefined) {
        lines.push(`> **Active Clients:** \`${formatCount(engine.clients)}\``);
      }
      const dbs = engine.databases || [];
      if (dbs.length === 0) {
        lines.push('> *No matching databases*');
      } else {
        dbs.forEach((db, idx) => {
          const branch = idx === dbs.length - 1 ? '╰' : '├';
          const sizeStr =
            db.size !== null && db.size !== undefined ? formatBytes(db.size, 1) : '—';
          const connStr =
            db.connections !== null && db.connections !== undefined
              ? ` · \`${formatCount(db.connections)}\` conn`
              : '';
          lines.push(`> ${branch} \`${cleanLabel(db.name, 28)}\` — **${sizeStr}**${connStr}`);
        });
      }
      value = fitLines(lines, FIELD_LIMIT, '> *…and {n} more databases*');
    }

    embed.addFields({
      name: `${statusDot} ${engine.label}${badge}`,
      value,
      inline: false,
    });
  }

  return embed.setFooter({ text: 'Database health • Live query' });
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
 * Builds the /pm2 dedicated process list embed with structured process cards
 * (or a compact summary list when managing more than 12 processes).
 */
export function buildPm2Embed(serverName, pm2Info) {
  const embed = new EmbedBuilder()
    .setTitle(`🔄 PM2 Process Manager • ${serverName}`)
    .setColor(0x2ecc71)
    .setTimestamp();

  if (!pm2Info || !pm2Info.available) {
    return embed
      .setColor(0xe74c3c)
      .setDescription('> ⚠️ PM2 is not installed or the PM2 daemon is not running.');
  }

  const processes = pm2Info.processes || [];
  if (processes.length === 0) {
    return embed.setDescription('> *No PM2 processes are currently managed.*');
  }

  const sorted = sortProcesses(processes);
  const onlineCount = sorted.filter((p) => p.status === 'online').length;
  const offlineCount = sorted.length - onlineCount;
  const embedColor =
    offlineCount === 0 ? 0x2ecc71 : onlineCount > 0 ? 0xf1c40f : 0xe74c3c;

  const summaryBar = `🟢 **${onlineCount}** Online  •  🔴 **${offlineCount}** Offline  •  📦 **${sorted.length}** Total`;
  embed.setColor(embedColor).setFooter({ text: 'PM2 Process Manager • Live query' });

  // Use card fields for small/medium lists; compact list in description for large fleets
  if (sorted.length <= 12) {
    embed.setDescription(summaryBar);
    for (const p of sorted) {
      const emoji = getPm2StatusEmoji(p.status);
      const isOnline = p.status === 'online';
      const pidText = p.pid ? ` · **PID:** \`${p.pid}\`` : '';
      const modeText = p.mode ? ` · **Mode:** \`${p.mode}\`` : '';
      const instancesText = p.instances > 1 ? ` (\`${p.instances}x\`)` : '';

      const value = isOnline
        ? `> **Status:** \`${p.status}\`${pidText}${modeText}${instancesText}\n` +
          `> **CPU:** \`${(p.cpu || 0).toFixed(1)}%\` · **RAM:** \`${formatBytes(p.memory || 0, 1)}\` · **Uptime:** \`${formatDuration(p.uptimeSeconds || 0)}\` · **Restarts:** \`${p.restarts || 0}\``
        : `> **Status:** \`${p.status || 'unknown'}\` · **Restarts:** \`${p.restarts || 0}\` · **RAM:** \`${formatBytes(p.memory || 0, 1)}\``;

      embed.addFields({
        name: `${emoji} ${cleanLabel(p.name, 32)}  \`#${p.id ?? 0}\``,
        value,
        inline: false,
      });
    }
    return embed;
  }

  const lines = sorted.map((p) => {
    const emoji = getPm2StatusEmoji(p.status);
    const name = cleanLabel(p.name, 24);
    const idBadge = `\`#${p.id ?? 0}\``;
    if (p.status === 'online') {
      const restartStr = p.restarts > 0 ? ` · ↺ \`${p.restarts}\`` : '';
      return `> ${emoji} ${idBadge} **${name}** — \`${(p.cpu || 0).toFixed(1)}%\` CPU · \`${formatBytes(p.memory || 0, 1)}\` · \`${formatDuration(p.uptimeSeconds || 0)}\`${restartStr}`;
    }
    return `> ${emoji} ${idBadge} **${name}** — \`${String(p.status || 'unknown').toUpperCase()}\` · ↺ \`${p.restarts || 0}\``;
  });

  const body = fitLines(
    lines,
    DESC_LIMIT - summaryBar.length - 2,
    '> *…and {n} more processes*'
  );

  return embed.setDescription(`${summaryBar}\n\n${body}`);
}
