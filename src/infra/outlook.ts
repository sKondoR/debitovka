import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Данные письма идут через JSON-файл: так не нужно экранировать кавычки и кириллицу в командной строке.
const SCRIPT = `
$d = Get-Content -Raw -Encoding UTF8 -LiteralPath $args[0] | ConvertFrom-Json
$o = New-Object -ComObject Outlook.Application
$m = $o.CreateItem(0)
$m.To = $d.to
$m.Subject = $d.subject
$m.HTMLBody = $d.html
$m.Display()
`

/**
 * Черновик в классическом Outlook через COM: адрес, тема, HTML-тело. Клиент проверяет и отправляет сам.
 * Бросает ошибку, если Outlook нет или он не поддерживает COM («новый Outlook»).
 */
export async function openOutlookDraft(letter: { to: string; subject: string; html: string }): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'debitorka-mail-'))
  try {
    const script = join(dir, 'draft.ps1')
    const data = join(dir, 'letter.json')
    // BOM: Windows PowerShell 5.1 читает скрипт без BOM в кодировке ANSI.
    await writeFile(script, `﻿${SCRIPT}`, 'utf8')
    await writeFile(data, JSON.stringify({ ...letter, html: `<html><body>${letter.html}</body></html>` }), 'utf8')
    await new Promise<void>((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, data], { timeout: 60_000, windowsHide: true }, (err, _out, stderr) => {
        if (err) reject(new Error(stderr.trim() || err.message))
        else resolve()
      })
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
