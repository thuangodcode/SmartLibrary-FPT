import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const cliPath = fileURLToPath(new URL('../node_modules/expo/bin/cli', import.meta.url));
const args = process.argv.slice(2);

function requestedPort(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--port' || arg === '-p') {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value < 0 || value > 65535) {
        throw new Error(`Invalid port: ${argv[index + 1] ?? ''}`);
      }
      return value;
    }
    if (arg.startsWith('--port=')) {
      const value = Number(arg.slice('--port='.length));
      if (!Number.isInteger(value) || value < 0 || value > 65535) {
        throw new Error(`Invalid port: ${arg.slice('--port='.length)}`);
      }
      return value;
    }
  }
  return 8081;
}

function isPortAvailable(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') resolve(false);
      else reject(error);
    });
    server.listen({ port, exclusive: true }, () => {
      server.close((error) => error ? reject(error) : resolve(true));
    });
  });
}

async function findAvailablePort(startPort) {
  if (startPort === 0) return 0;
  for (let port = startPort; port <= 65535; port += 1) {
    if (await isPortAvailable(port)) return port;
  }
  throw new Error(`No available port found from ${startPort} to 65535.`);
}

try {
  const requested = requestedPort(args);
  const port = await findAvailablePort(requested);
  if (port !== requested) {
    console.log(`Port ${requested} is busy; starting Expo on port ${port}.`);
  }

  const expoArgs = args.filter((arg, index) => {
    if (arg === '--port' || arg === '-p') return false;
    if (args[index - 1] === '--port' || args[index - 1] === '-p') return false;
    return !arg.startsWith('--port=');
  });
  expoArgs.push('--port', String(port));

  const child = spawn(process.execPath, [cliPath, 'start', '--lan', '--go', ...expoArgs], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: process.env,
  });
  child.on('error', (error) => {
    console.error(`Could not start Expo CLI: ${error.message}`);
    process.exitCode = 1;
  });
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
