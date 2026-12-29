import { execSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverDir = path.join(rootDir, 'server');
const viteBin = path.join(rootDir, 'node_modules', '.bin', 'vite');
const nestBin = path.join(serverDir, 'node_modules', '.bin', 'nest');

function prefixStream(stream, prefix, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${prefix} ${buffer}\n`);
    }
  });
}

function cleanupStaleWorkspaceProcesses() {
  const markers = [
    viteBin,
    nestBin,
    path.join(serverDir, 'dist/src/main'),
  ];

  try {
    const output = execSync('ps -eo pid=,args=', { encoding: 'utf8' });
    const stalePids = [];
    for (const line of output.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const spaceIdx = trimmed.indexOf(' ');
      if (spaceIdx <= 0) continue;
      const pid = Number(trimmed.slice(0, spaceIdx).trim());
      const args = trimmed.slice(spaceIdx + 1);
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
      if (markers.some((marker) => args.includes(marker))) {
        stalePids.push(pid);
      }
    }

    if (stalePids.length > 0) {
      console.log(
        `[dev] Stopping ${stalePids.length} stale dev process(es) on ports 3001/5173...`,
      );
      for (const pid of stalePids) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Already stopped
        }
      }
      execSync('sleep 0.4');
      for (const pid of stalePids) {
        try {
          process.kill(pid, 0);
          process.kill(pid, 'SIGKILL');
        } catch {
          // Exited cleanly
        }
      }
    }
  } catch {
    // Non-fatal if ps is unavailable
  }
}

cleanupStaleWorkspaceProcesses();

try {
  execSync('docker compose up -d', { cwd: rootDir, stdio: 'inherit' });
} catch {
  console.error('[dev] Warning: failed to verify Docker PostgreSQL container.');
}

const children = [];
let shuttingDown = false;

function startChild(name, command, args, cwd) {
  const child = spawn(command, args, {
    cwd,
    detached: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });

  prefixStream(child.stdout, `[${name}]`, process.stdout);
  prefixStream(child.stderr, `[${name}]`, process.stderr);

  child.on('exit', (code) => {
    if (!shuttingDown && code !== 0) {
      console.error(`[${name}] exited with code ${code}; shutting down...`);
      shutdown(code ?? 1);
    }
  });

  children.push(child);
  return child;
}

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  for (const child of children) {
    if (child.pid && !child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already exited processes
      }
    }
  }

  setTimeout(() => {
    for (const child of children) {
      if (child.pid) {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }
    }
    process.exit(exitCode);
  }, 1000).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));

console.log('[dev] Starting NestJS backend (port 3001) and Vite web app (port 5173)...');
console.log('[dev] Backend TypeScript compilation may take ~30-90s before /api is ready.');
startChild('api', nestBin, ['start', '--watch'], serverDir);
startChild('web', viteBin, [], rootDir);

