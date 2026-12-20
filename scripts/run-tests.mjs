// 测试启动器：把临时目录指向项目内，规避部分 Windows 环境下 vitest
// 写系统 TEMP/ssr 缓存时的 EPERM 告警。
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = join(root, '.tmp');
mkdirSync(tmp, { recursive: true });

const env = { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp };
const entry = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const result = spawnSync(process.execPath, [entry, 'run'], { cwd: root, env, stdio: 'inherit' });
process.exit(result.status ?? 1);
