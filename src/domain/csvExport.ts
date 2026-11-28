import type { Account, Category, Transaction } from '../db/types'
import { formatDMY } from '../lib/dates'

const KIND: Record<Transaction['kind'], string> = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', aportacion: 'Aportación' }

const esc = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
// Un texto que empieza por = + - @ (p. ej. un concepto de un extracto) Excel y Numbers lo ejecutan
// como fórmula al abrir el CSV: se le antepone un apóstrofo para que se vea como texto.
const text = (v: string) => esc(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v)
const num = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

/** CSV con ";" y coma decimal, listo para abrir en Numbers o Excel en español */
export function transactionsToCSV(txs: Transaction[], accounts: Account[], categories: Category[]): string {
  const acc = new Map(accounts.map((a) => [a.id, a.name]))
  const cat = new Map(categories.map((c) => [c.id, c]))
  const catName = (id: string | null) => {
    if (!id) return ''
    const c = cat.get(id)
    if (!c) return ''
    const parent = c.parentId ? cat.get(c.parentId) : undefined
    return parent ? `${parent.name} › ${c.name}` : c.name
  }
  const header = ['Fecha', 'Cuenta', 'Concepto', 'Importe', 'Categoría', 'Tipo', 'Estado', 'Notas', 'Etiquetas', 'Concepto del banco']
  const lines = [header.join(';')]
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
  for (const t of sorted) {
    const rows = t.splits?.length ? t.splits.map((s) => ({ amount: s.amount, categoryId: s.categoryId })) : [{ amount: t.amount, categoryId: t.categoryId }]
    for (const r of rows) {
      lines.push(
        [
          esc(formatDMY(t.date)),
          text(acc.get(t.accountId) ?? ''),
          text(t.description),
          esc(num(r.amount)),
          text(catName(r.categoryId)),
          esc(KIND[t.kind] + (t.excluded ? ' (no cuenta)' : '')),
          esc(t.status === 'pendiente' ? 'Pendiente' : 'Confirmado'),
          text(t.notes ?? ''),
          text(t.tags.join(', ')),
          text(t.bankDescription ?? ''),
        ].join(';'),
      )
    }
  }
  return '﻿' + lines.join('\r\n') + '\r\n'
}

/**
 * CSV para Invertio (la IA de inversiones de Jaime, en El Bola): fecha, concepto, importe, cuenta y categoría.
 * Solo gastos, ingresos y aportaciones reales: sin traspasos entre cuentas propias, ajustes de saldo,
 * movimientos que no cuentan ni pagos pendientes (al conciliarlos cambia el concepto y se duplicarían).
 * Invertio no duplica lo que ya tiene (fecha + importe + concepto + cuenta), así que se puede reenviar entero.
 */
export function transactionsToInvertioCSV(txs: Transaction[], accounts: Account[], categories: Category[], since?: string): string {
  const acc = new Map(accounts.map((a) => [a.id, a.name]))
  const cat = new Map(categories.map((c) => [c.id, c]))
  const catName = (id: string | null) => {
    const c = id ? cat.get(id) : undefined
    if (!c) return ''
    const parent = c.parentId ? cat.get(c.parentId) : undefined
    return parent ? `${parent.name} › ${c.name}` : c.name
  }
  const clean = (v: string) => esc(v.replace(/\s+/g, ' ').trim())
  const lines = ['Fecha;Concepto;Importe;Cuenta;Categoría']
  const sorted = txs
    .filter((t) => t.kind !== 'transferencia' && !t.excluded && t.status !== 'pendiente' && !t.externalId?.startsWith('ajuste-') && (!since || t.date >= since))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
  for (const t of sorted) {
    const rows = t.splits?.length ? t.splits.map((s) => ({ amount: s.amount, categoryId: s.categoryId })) : [{ amount: t.amount, categoryId: t.categoryId }]
    for (const r of rows) {
      if (!r.amount) continue
      lines.push([t.date, clean(t.description) || 'Sin concepto', num(r.amount), clean(acc.get(t.accountId) ?? ''), clean(catName(r.categoryId))].join(';'))
    }
  }
  return lines.join('\n') + '\n'
}
