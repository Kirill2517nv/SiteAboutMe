#!/usr/bin/env bash
# Один запуск DeepSeek Harness из корня Site. Текст задания всегда идёт в stdin.
set -euo pipefail

usage() {
    echo 'Использование: deepseek-worker.sh "задание" | deepseek-worker.sh -f файл' >&2
    exit 2
}

if [[ ${1:-} == -f ]]; then
    [[ $# == 2 && -f "$2" && -r "$2" ]] || usage
    task=$(cat -- "$2")
else
    [[ $# == 1 ]] || usage
    task=$1
fi
[[ $task =~ [^[:space:]] ]] || usage

# На Windows установщик Desktop не всегда добавляет dsh.cmd в PATH.
if [[ -n ${DSH_BIN:-} ]]; then
    cli=$DSH_BIN
elif command -v dsh >/dev/null; then
    cli=dsh
elif command -v dsh.cmd >/dev/null; then
    cli=dsh.cmd
else
    cli="$HOME/AppData/Local/Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd"
fi
[[ -f "$cli" ]] || command -v "$cli" >/dev/null || {
    echo 'DeepSeek Harness не найден. Укажи путь к dsh или dsh.cmd в DSH_BIN.' >&2
    exit 127
}

if [[ -z ${DEEPSEEK_API_KEY:-} && -r "$HOME/.deepseek_key" ]]; then
    DEEPSEEK_API_KEY=$(<"$HOME/.deepseek_key")
    DEEPSEEK_API_KEY=${DEEPSEEK_API_KEY%$'\r'}
fi
: "${DEEPSEEK_API_KEY:?нет ключа в DEEPSEEK_API_KEY или ~/.deepseek_key}"
export DEEPSEEK_API_KEY PYTHONIOENCODING=utf-8

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
printf '%s' "$task" | "$cli" headless --patch scripts/deepseek-worker.yml \
    --permission-mode workspace-write --approval-policy never -
