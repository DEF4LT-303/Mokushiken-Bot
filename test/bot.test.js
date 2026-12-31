import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runTests() {
  console.log('🧪 Starting test suite...\n');

  // 1. Test Formatters
  console.log('Testing src/utils/formatters.js...');
  const {
    formatBytes,
    formatDuration,
    formatBitrate,
    generateProgressBar,
    getHealthStatus,
  } = await import('../src/utils/formatters.js');

  assert.strictEqual(formatBytes(0), '0 B');
  assert.strictEqual(formatBytes(1024), '1 KB');
  assert.strictEqual(formatBytes(1024 * 1024 * 5), '5 MB');
  assert.strictEqual(formatDuration(65), '1m 5s');
  assert.strictEqual(formatDuration(86400 + 3600), '1d 1h');
  assert.strictEqual(formatDuration(0), '0s');
  assert.strictEqual(formatBitrate(1024 * 50), '50 KB/s');

  const bar = generateProgressBar(50, 10);
  assert.ok(bar.includes('50.0%'), 'Progress bar should show 50.0%');

  const healthGreen = getHealthStatus(20, 30, 40);
  assert.strictEqual(healthGreen.emoji, '🟢');
  const healthYellow = getHealthStatus(80, 50, 40);
  assert.strictEqual(healthYellow.emoji, '🟡');
  const healthRed = getHealthStatus(95, 50, 40);
  assert.strictEqual(healthRed.emoji, '🔴');
  console.log('  ✅ Formatters passed.');

  // 1b. Test Logger
  console.log('\nTesting src/utils/logger.js...');
  const { logger } = await import('../src/utils/logger.js');
  assert.ok(typeof logger.info === 'function');
  assert.ok(typeof logger.warn === 'function');
  assert.ok(typeof logger.error === 'function');
  assert.ok(typeof logger.monitor === 'function');
  assert.ok(typeof logger.cmd === 'function');
  logger.info('Test info log message');
  logger.cmd('TestUser#1234', '123456789', 'TestServer', 'ping', 15, true);
  console.log('  ✅ Logger passed.');

  // 2. Test Storage Operations
  console.log('\nTesting src/utils/storage.js...');
  const {
    loadState,
    saveState,
    setMonitorConfig,
    getMonitorConfig,
    updateMessageId,
    removeMonitorConfig,
    getAllMonitorConfigs,
  } = await import('../src/utils/storage.js');

  // Test set
  setMonitorConfig('test-guild-1', { channelId: 'chan-123', messageId: 'msg-456' });
  const cfg = getMonitorConfig('test-guild-1');
  assert.ok(cfg, 'Config should exist');
  assert.strictEqual(cfg.channelId, 'chan-123');
  assert.strictEqual(cfg.messageId, 'msg-456');

  // Test update
  updateMessageId('test-guild-1', 'msg-789');
  const updatedCfg = getMonitorConfig('test-guild-1');
  assert.strictEqual(updatedCfg.messageId, 'msg-789');

  // Test getAll
  const all = getAllMonitorConfigs();
  assert.ok(all.some((c) => c.guildId === 'test-guild-1'));

  // Test remove
  removeMonitorConfig('test-guild-1');
  assert.strictEqual(getMonitorConfig('test-guild-1'), null);
  console.log('  ✅ Storage passed.');

  // 3. Test SystemService
  console.log('\nTesting src/services/systemService.js...');
  const {
    getSystemStats,
    getDetailedDisks,
    getDetailedNetwork,
    getTopProcesses,
    getDockerInfo,
    getPm2Stats,
  } = await import('../src/services/systemService.js');

  const stats = await getSystemStats();
  assert.ok(stats.serverName, 'Stats should have serverName');
  assert.ok(typeof stats.cpu.usagePercent === 'number', 'CPU percent should be number');
  assert.ok(typeof stats.memory.percent === 'number', 'Memory percent should be number');
  assert.ok(typeof stats.disk.percent === 'number', 'Disk percent should be number');
  assert.ok(typeof stats.network.rxSec === 'number', 'Network rxSec should be number');
  assert.ok('available' in stats.pm2, 'Stats should contain pm2 status');
  console.log('  ✅ getSystemStats passed.');

  const pm2 = await getPm2Stats();
  assert.ok('available' in pm2, 'getPm2Stats should return available flag');
  assert.ok(Array.isArray(pm2.processes), 'getPm2Stats should return processes array');
  console.log(`  ✅ getPm2Stats passed (PM2 available: ${pm2.available}).`);

  const disks = await getDetailedDisks();
  assert.ok(Array.isArray(disks), 'Disks should be array');
  console.log(`  ✅ getDetailedDisks passed (${disks.length} disks detected).`);

  const networks = await getDetailedNetwork();
  assert.ok(Array.isArray(networks), 'Networks should be array');
  console.log(`  ✅ getDetailedNetwork passed (${networks.length} interfaces detected).`);

  const procs = await getTopProcesses('cpu', 5);
  assert.ok(Array.isArray(procs), 'Processes should be array');
  assert.ok(procs.length <= 5, 'Processes count should respect limit');
  console.log(`  ✅ getTopProcesses passed (${procs.length} processes listed).`);

  const docker = await getDockerInfo();
  assert.ok('available' in docker, 'Docker info should contain available flag');
  console.log(`  ✅ getDockerInfo passed (Docker available: ${docker.available}).`);

  // 4. Test EmbedBuilder
  console.log('\nTesting src/services/embedBuilder.js...');
  const {
    buildMonitorEmbed,
    buildStatusSnapshotEmbed,
    buildTopProcessesEmbed,
    buildDiskEmbed,
    buildNetworkEmbed,
    buildDockerEmbed,
    buildPm2Embed,
    buildDatabaseEmbed,
    getPm2StatusEmoji,
    formatPm2Process,
    getPm2FieldTitle,
    formatPm2Summary,
  } = await import('../src/services/embedBuilder.js');

  // Test PM2 formatting helpers
  assert.strictEqual(getPm2StatusEmoji('online'), '🟢');
  assert.strictEqual(getPm2StatusEmoji('stopped'), '🔴');
  assert.strictEqual(getPm2StatusEmoji('errored'), '🔴');
  assert.strictEqual(getPm2StatusEmoji('restarting'), '🟡');
  assert.strictEqual(getPm2StatusEmoji('stopping'), '🟠');
  assert.strictEqual(getPm2StatusEmoji('other'), '⚪');

  const mockProcOnline = {
    id: 0,
    name: 'api-server',
    status: 'online',
    cpu: 1.2,
    memory: 134639616,
    uptimeSeconds: 483240,
    restarts: 0,
  };
  const onlineLine = formatPm2Process(mockProcOnline);
  assert.ok(onlineLine.includes('🟢'), 'Online process should have green status emoji');
  assert.ok(onlineLine.includes('api-server'), 'Process name should be included');
  assert.ok(onlineLine.includes('1.2%'), 'CPU should be formatted');
  assert.ok(onlineLine.includes('128.4 MB'), 'Memory should be formatted');
  assert.ok(onlineLine.includes('5d 14h'), 'Uptime should be formatted');

  const mockProcStopped = {
    id: 1,
    name: 'worker-queue',
    status: 'stopped',
    cpu: 0,
    memory: 0,
    uptimeSeconds: 0,
    restarts: 4,
  };
  const stoppedLine = formatPm2Process(mockProcStopped);
  assert.ok(stoppedLine.includes('🔴'), 'Stopped process should have red status emoji');
  assert.ok(stoppedLine.includes('STOPPED'), 'Status should be STOPPED');
  assert.ok(stoppedLine.includes('4'), 'Restarts count should be shown');

  const mockPm2Data = {
    available: true,
    processes: [mockProcOnline, mockProcStopped],
  };
  const title = getPm2FieldTitle(mockPm2Data);
  assert.strictEqual(title, '🔄 PM2 Servers (1/2 Online)');

  const summary = formatPm2Summary(mockPm2Data);
  assert.ok(summary.includes('api-server'));
  assert.ok(summary.includes('worker-queue'));

  const emptyTitle = getPm2FieldTitle({ available: true, processes: [] });
  assert.strictEqual(emptyTitle, '🔄 PM2 Servers (0 Apps)');

  const inactiveSummary = formatPm2Summary({ available: false, processes: [] });
  assert.ok(inactiveSummary.includes('PM2 is inactive or not found.'));

  const monitorEmbed = buildMonitorEmbed(stats, 42, 'https://example.com/avatar.png');
  assert.ok(monitorEmbed.data.title.includes('VPS Monitor'), 'Title check');
  assert.strictEqual(monitorEmbed.data.thumbnail.url, 'https://example.com/avatar.png');
  assert.ok(monitorEmbed.data.fields.length >= 8, 'Fields check');

  // Verify restored rich resource fields (CPU, Memory, Storage)
  const cpuField = monitorEmbed.data.fields.find((f) => f.name.includes('CPU'));
  assert.ok(cpuField, 'CPU field must exist');
  assert.ok(cpuField.value.includes('Overall:'), 'CPU field must contain Overall load bar');

  const memField = monitorEmbed.data.fields.find((f) => f.name.includes('Memory'));
  assert.ok(memField, 'Memory field must exist');
  assert.ok(memField.value.includes('**RAM:**'), 'Memory field must show RAM bar');

  const storageField = monitorEmbed.data.fields.find((f) => f.name.includes('Storage'));
  assert.ok(storageField, 'Storage field must exist');
  assert.strictEqual(storageField.name, '💾 Storage Distribution');

  // Verify PM2 field in monitor embed with mock data
  const statsWithPm2 = { ...stats, pm2: mockPm2Data };
  const monitorWithPm2 = buildMonitorEmbed(statsWithPm2, 42);
  const pm2Field = monitorWithPm2.data.fields.find((f) => f.name.includes('PM2'));
  assert.ok(pm2Field, 'PM2 field must exist in monitor embed');
  assert.strictEqual(pm2Field.name, '🔄 PM2 Servers (1/2 Online)');
  assert.ok(pm2Field.value.includes('api-server'));
  assert.ok(pm2Field.value.includes('worker-queue'));

  const statusEmbed = buildStatusSnapshotEmbed(stats, 42, 'https://example.com/avatar.png');
  assert.ok(statusEmbed.data.title.includes('System Snapshot'), 'Status embed check');
  assert.strictEqual(statusEmbed.data.thumbnail.url, 'https://example.com/avatar.png');

  // Verify PM2 field in status embed with mock data
  const statusWithPm2 = buildStatusSnapshotEmbed(statsWithPm2, 42);
  const statusPm2Field = statusWithPm2.data.fields.find((f) => f.name.includes('PM2'));
  assert.ok(statusPm2Field, 'PM2 field must exist in status embed');
  assert.strictEqual(statusPm2Field.name, '🔄 PM2 Servers (1/2 Online)');
  assert.ok(statusPm2Field.value.includes('api-server'));

  const topEmbed = buildTopProcessesEmbed(stats.serverName, procs, 'cpu');
  assert.ok(topEmbed.data.title.includes('Top Processes'), 'Top embed check');

  const diskEmbed = buildDiskEmbed(stats.serverName, disks);
  assert.ok(diskEmbed.data.title.includes('Storage Partitions'), 'Disk embed check');

  const netEmbed = buildNetworkEmbed(stats.serverName, networks);
  assert.ok(netEmbed.data.title.includes('Network Interfaces'), 'Network embed check');

  const dockerEmbed = buildDockerEmbed(stats.serverName, docker);
  assert.ok(dockerEmbed.data.title.includes('Docker Containers'), 'Docker embed check');

  const pm2Embed = buildPm2Embed(stats.serverName, mockPm2Data);
  assert.ok(pm2Embed.data.title.includes('PM2 Process Manager'), 'PM2 embed check');
  assert.ok(pm2Embed.data.description.includes('**1** Online'));
  assert.strictEqual(pm2Embed.data.fields.length, 2, 'PM2 embed should show 2 process cards');
  assert.ok(pm2Embed.data.fields.some((f) => f.name.includes('api-server')));
  assert.ok(pm2Embed.data.fields.some((f) => f.name.includes('worker-queue')));

  const pm2InactiveEmbed = buildPm2Embed(stats.serverName, { available: false, processes: [] });
  assert.ok(pm2InactiveEmbed.data.description.includes('not installed'));
  console.log('  ✅ EmbedBuilder passed.');

  // Large process lists must stay within Discord's limits
  const many = Array.from({ length: 200 }, (_, i) => ({
    ...mockProcOnline,
    id: i,
    name: `very-long-process-name-${i}`,
    status: i % 2 ? 'errored' : 'online',
  }));
  const bigData = { available: true, processes: many };
  assert.ok(formatPm2Summary(bigData).length <= 1024, 'PM2 field must fit');
  assert.ok(buildPm2Embed('x', bigData).data.description.length <= 4096, 'PM2 embed must fit');

  // 4a. Test Database Service with fake client output (no real servers needed)
  console.log('\nTesting src/services/databaseService.js...');
  const { getDatabaseStats } = await import('../src/services/databaseService.js');
  const calls = [];
  const fakeRun = async (command, args, env = {}) => {
    calls.push({ command, args, env });
    if (command === 'psql') return 'app_db\t1288490188\t4\t16.2 (Ubuntu)\npostgres\t8000000\t0\t16.2\n';
    if (command === 'mysql') throw Object.assign(new Error('nope'), { code: 'ENOENT' });
    if (command === 'mariadb') return 'shop\t356515840\t1\t10.11.6-MariaDB\nsys\t16384\t0\t10.11.6\n';
    if (command === 'mongosh') return '{"version":"7.0.5","clients":6,"databases":[{"name":"logs","size":5000},{"name":"admin","size":10}]}\n';
    return '# Server\r\nredis_version:7.2.4\r\nused_memory:12582912\r\nconnected_clients:4\r\ndb0:keys=1200,expires=0\r\n';
  };
  const dbOptions = {
    engines: ['postgres', 'mariadb', 'mongodb', 'redis'],
    names: [],
    urls: { postgres: 'postgres://mon:p%40ss@127.0.0.1:5432/postgres', redis: 'redis://:secret@127.0.0.1:6379' },
    run: fakeRun,
    useCache: false,
  };
  const dbData = await getDatabaseStats(dbOptions);
  const [pg, maria, mongo, redis] = dbData.engines;
  assert.deepStrictEqual(pg.databases, [{ name: 'app_db', size: 1288490188, connections: 4 }]);
  assert.strictEqual(pg.version, '16.2');
  assert.strictEqual(maria.databases[0].name, 'shop');
  assert.strictEqual(maria.databases.length, 1, 'System schemas are hidden');
  assert.strictEqual(mongo.databases.length, 1);
  assert.strictEqual(redis.keys, 1200);
  assert.strictEqual(calls.find((c) => c.command === 'psql').env.PGPASSWORD, 'p@ss');
  assert.ok(calls.every((c) => !c.args.join(' ').match(/secret|p@ss|p%40ss/)), 'Passwords must not be in argv');

  const filtered = await getDatabaseStats({ ...dbOptions, engines: ['postgres'], names: ['postgres'] });
  assert.deepStrictEqual(filtered.engines[0].databases.map((d) => d.name), ['postgres']);

  const failed = await getDatabaseStats({
    ...dbOptions,
    engines: ['redis'],
    run: async () => 'NOAUTH Authentication required.\n',
  });
  assert.strictEqual(failed.engines[0].online, false);
  assert.strictEqual(failed.engines[0].error, 'login failed');

  assert.strictEqual((await getDatabaseStats({ engines: [] })).enabled, false);

  const withDb = buildMonitorEmbed({ ...statsWithPm2, databases: dbData }, 42);
  const dbField = withDb.data.fields.find((f) => f.name.includes('Databases'));
  assert.strictEqual(dbField.name, '🗄️ Databases (4/4 Online)');
  assert.ok(dbField.value.includes('app_db') && dbField.value.length <= 1024);
  const dbEmbed = buildDatabaseEmbed('x', dbData);
  assert.ok(dbEmbed.data.description.includes('**4** Online'));
  assert.ok(dbEmbed.data.fields.some((f) => f.value.includes('shop')));
  console.log('  ✅ Database service passed.');

  if (process.env.PREVIEW) {
    console.log(JSON.stringify(withDb.data.fields.map((f) => [f.name, f.value])));
    console.log(withDb.data.description);
    for (const f of withDb.data.fields) console.log(`\n## ${f.name}\n${f.value}`);
  }

  // 4b. Test Presence Function
  console.log('\nTesting updateBotPresence in src/services/monitorService.js...');
  const { updateBotPresence } = await import('../src/services/monitorService.js');
  assert.ok(typeof updateBotPresence === 'function');
  // Run with null client (should safely no-op without throwing)
  updateBotPresence(stats);
  console.log('  ✅ updateBotPresence safely handled.');

  // 4c. Test Permission Helpers
  console.log('\nTesting src/utils/permissions.js...');
  const { isServerOwner, ensureServerOwner } = await import('../src/utils/permissions.js');
  assert.strictEqual(isServerOwner({ guild: null }), false);
  assert.strictEqual(isServerOwner({ guild: { ownerId: '123' }, user: { id: '123' } }), true);
  assert.strictEqual(isServerOwner({ guild: { ownerId: '123' }, user: { id: '999' } }), false);
  console.log('  ✅ Permissions helpers passed.');

  // 5. Test Slash Commands
  console.log('\nTesting command definitions in src/commands/...');
  const commandsPath = path.join(__dirname, '../src/commands');
  const commandFiles = fs.readdirSync(commandsPath).filter((f) => f.endsWith('.js'));

  for (const file of commandFiles) {
    const mod = await import(pathToFileURL(path.join(commandsPath, file)).href);
    assert.ok(mod.data, `${file} must export data`);
    assert.ok(typeof mod.data.toJSON === 'function', `${file} data must have toJSON()`);
    const json = mod.data.toJSON();
    assert.ok(json.name, `${file} must have command name`);
    assert.ok(json.description, `${file} must have command description`);
    assert.ok(typeof mod.execute === 'function', `${file} must export execute function`);
    console.log(`  ✅ Command /${json.name} verified`);
  }

  console.log('\n🎉 ALL TESTS PASSED SUCCESSFULLY!');
}

runTests().catch((err) => {
  console.error('\n❌ Test failure:', err);
  process.exit(1);
});
