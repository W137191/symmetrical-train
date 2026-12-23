#!/usr/bin/env bash
# 一键验证脚本：测试 + 类型检查 + 生产构建。
# 用法：bash verify.sh
# 依赖：Node.js 18+（推荐 20+）、npm。首次使用请先 npm install。

set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "[0/2] 未检测到 node_modules，先安装依赖 ..."
  npm install
fi

echo "[1/2] 运行测试套件 ..."
npm test

echo "[2/2] TypeScript 类型检查与生产构建 ..."
npm run build

echo "验证通过：测试与构建均成功。"
