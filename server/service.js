'use strict';
// `navigater service install|uninstall|status` — run NaviGater in the
// background at boot instead of a terminal. Linux uses systemd; Windows uses
// NSSM (winget install NSSM.NSSM). Deliberately minimal: no bundled daemon,
// no native modules — the platform's own service manager does the work.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { version: VERSION } = require('../package.json');

// Windows SCM names are case-insensitive, so this matches a manually-created
// "NaviGater" service too.
const NAME = 'navigater';

function die(msg) {
  console.error(msg);
  process.exit(1);
}

// Same default the server itself would use (mirrors db.js): installed runs put
// the DB in the user data dir, repo-checkout runs in the repo data dir.
// NAVIGATER_DB env wins. The service pins this so a LocalSystem/root service
// uses the same database as the user's interactive runs (LocalSystem has a
// different APPDATA/HOME, so it would otherwise get a different DB).
function defaultDbPath() {
  if (process.env.NAVIGATER_DB) return path.resolve(process.env.NAVIGATER_DB);
  const installed = __dirname.split(path.sep).includes('node_modules');
  return installed
    ? path.join(process.env.APPDATA || os.homedir(), 'navigater', 'navigater.db')
    : path.join(__dirname, '..', 'data', 'navigater.db');
}

// Forward only the start flags the user actually passed; omitted flags let the
// server apply its own defaults at service start.
function parseFlags(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-p' || a === '--port' || a === '--ui-port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        die(`Invalid ${a}: ${argv[i] === undefined ? '(missing)' : argv[i]}`);
      }
      if (a === '--ui-port') opts.uiPort = n; else opts.port = n;
    } else if (a === '--host') {
      if (argv[i + 1] === undefined) die('--host requires an address');
      opts.host = argv[++i];
    } else {
      die(`Unknown option for service command: ${a}\nUsage: navigater service install [--host <addr>] [-p <port>] [--ui-port <port>]`);
    }
  }
  return opts;
}

function serverArgs(opts) {
  const a = [];
  if (opts.host !== undefined) a.push('--host', String(opts.host));
  if (opts.port !== undefined) a.push('--port', String(opts.port));
  if (opts.uiPort !== undefined) a.push('--ui-port', String(opts.uiPort));
  return a.join(' ');
}

// Run a command, inheriting stdio so the user sees real output. Returns the
// exit status; hard errors (missing binary, non-zero exit) abort.
function exec(cmd, args, { optional = false } = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true });
  if (r.error) {
    if (r.error.code === 'ENOENT') {
      if (optional) return null;
      die(`Command not found: ${cmd}`);
    }
    if (optional) return null;
    die(`${cmd} ${args.join(' ')} failed: ${r.error.message}`);
  }
  if (r.status !== 0 && !optional) die(`${cmd} ${args.join(' ')} failed (exit ${r.status})`);
  return r.status;
}

// ---------- Windows (NSSM) ----------

function win32() {
  const probe = spawnSync('nssm', ['version'], { encoding: 'utf8', windowsHide: true });
  if (probe.error) return null;
  return 'nssm';
}

function serviceExists() {
  const r = spawnSync('sc', ['query', NAME], { encoding: 'utf8', windowsHide: true });
  return r.status === 0; // sc query exits 1060 when the service does not exist.
}

function win32Install(opts) {
  const nssm = win32();
  if (!nssm) {
    die('NSSM is required to run NaviGater as a Windows service.\n' +
      'Install it with:  winget install NSSM.NSSM -e\n' +
      'then re-run:      navigater service install');
  }
  if (serviceExists()) {
    console.log(`Service "${NAME}" already exists — replacing it.`);
    exec(nssm, ['stop', NAME], { optional: true });
    exec(nssm, ['remove', NAME, 'confirm']);
  }
  const entry = path.join(__dirname, 'index.js');
  const flags = serverArgs(opts);
  // NSSM 3-arg form: Application = program, AppParameters = everything after.
  // The entry script must be part of AppParameters or node starts with no script.
  const args = flags ? `${entry} ${flags}` : entry;
  exec(nssm, ['install', NAME, process.execPath, args]);
  exec(nssm, ['set', NAME, 'AppDirectory', path.join(__dirname, '..')]);
  exec(nssm, ['set', NAME, 'AppEnvironmentExtra', `NAVIGATER_DB=${defaultDbPath()}`]);
  exec(nssm, ['set', NAME, 'AppRestartDelay', '3000']);
  exec(nssm, ['set', NAME, 'AppExit', 'Default', 'Restart']);
  exec(nssm, ['start', NAME]);
  console.log(`NaviGater v${VERSION} service installed and started (service name: ${NAME}).`);
  console.log(`Manage it:  nssm status|stop|restart|start ${NAME}`);
}

function win32Uninstall() {
  const nssm = win32();
  if (!nssm) die('NSSM is required on Windows. Install it with:  winget install NSSM.NSSM -e');
  if (!serviceExists()) {
    console.log(`No service named "${NAME}" is installed.`);
    return;
  }
  exec(nssm, ['stop', NAME], { optional: true });
  exec(nssm, ['remove', NAME, 'confirm']);
  console.log(`Service "${NAME}" removed.`);
}

function win32Status() {
  const nssm = win32();
  if (!nssm) die('NSSM is required on Windows. Install it with:  winget install NSSM.NSSM -e');
  exec(nssm, ['status', NAME], { optional: true });
}

// ---------- Linux (systemd) ----------

function linuxInstall(opts) {
  const unitPath = `/etc/systemd/system/${NAME}.service`;
  const entry = path.join(__dirname, 'index.js');
  const args = serverArgs(opts);
  const unit = `[Unit]
Description=NaviGater — self-hosted gateway for local HTTP services
After=network.target

[Service]
Type=simple
ExecStart=${process.execPath} ${entry}${args ? ' ' + args : ''}
Restart=on-failure
RestartSec=3
Environment=NAVIGATER_DB=${defaultDbPath()}

[Install]
WantedBy=multi-user.target
`;
  try {
    fs.writeFileSync(unitPath, unit);
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      die(`Cannot write ${unitPath} — permission denied.\nRe-run as root:  sudo navigater service install`);
    }
    die(`Cannot write ${unitPath}: ${err.message}`);
  }
  console.log(`Wrote ${unitPath}`);
  exec('systemctl', ['daemon-reload']);
  const active = spawnSync('systemctl', ['is-active', '--quiet', NAME], { windowsHide: true }).status === 0;
  if (active) exec('systemctl', ['restart', NAME]);
  else exec('systemctl', ['enable', '--now', NAME]);
  console.log(`NaviGater v${VERSION} service installed and started (unit: ${NAME}.service).`);
  console.log(`Manage it:  systemctl status ${NAME}`);
}

function linuxUninstall() {
  const unitPath = `/etc/systemd/system/${NAME}.service`;
  exec('systemctl', ['stop', NAME], { optional: true });
  exec('systemctl', ['disable', NAME], { optional: true });
  try {
    fs.rmSync(unitPath, { force: true });
  } catch (err) {
    die(`Cannot remove ${unitPath}: ${err.message}\nRe-run as root:  sudo navigater service uninstall`);
  }
  exec('systemctl', ['daemon-reload']);
  console.log(`Service "${NAME}" removed.`);
}

function linuxStatus() {
  exec('systemctl', ['status', '--no-pager', NAME], { optional: true });
}

// ---------- entry ----------

function usage() {
  console.log(`Usage: navigater service <command> [options]

Commands:
  install      install and start the background service
  uninstall    stop and remove the service
  status       show service status

Options (forwarded to the server when installing):
  -p, --port <n>    gateway port
      --host <addr>  bind address
      --ui-port <n>  serve the web UI + admin API on a separate port

Linux uses systemd (install/uninstall need root: sudo navigater service install).
Windows uses NSSM: winget install NSSM.NSSM -e, then re-run install.`);
}

function run(argv) {
  const cmd = argv[0];
  const flags = parseFlags(argv.slice(1));
  if (cmd === 'install') {
    if (process.platform === 'win32') win32Install(flags);
    else if (process.platform === 'linux') linuxInstall(flags);
    else die(`Installing the service is not supported on ${process.platform}. Use Docker, pm2, or your platform's service manager.`);
  } else if (cmd === 'uninstall') {
    if (process.platform === 'win32') win32Uninstall();
    else if (process.platform === 'linux') linuxUninstall();
    else die(`Uninstalling the service is not supported on ${process.platform}.`);
  } else if (cmd === 'status') {
    if (process.platform === 'win32') win32Status();
    else if (process.platform === 'linux') linuxStatus();
    else die(`Service status is not supported on ${process.platform}.`);
  } else {
    usage();
    process.exit(cmd === undefined ? 0 : 1);
  }
}

module.exports = { run };