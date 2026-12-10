#!/usr/bin/env bash
# Build + serve the app against a local anvil fork (see docs/E2E_WALLET.md). Usage: bash test/e2e-wallet/serve-fork.sh build|start
set -e
export NEXT_PUBLIC_RPC_URL=${FORK_RPC:-http://127.0.0.1:8545}
export RPC_URL=$NEXT_PUBLIC_RPC_URL
export INDEXER_URL=${INDEXER_URL:-https://hyperindex-production-11670b70.up.railway.app}
export SESSION_SECRET=${SESSION_SECRET:-e2e-local-only-secret-0123456789}
if [ "$1" = "build" ]; then ./node_modules/.bin/next build; else ./node_modules/.bin/next start -p ${PORT:-3101} -H 127.0.0.1; fi
