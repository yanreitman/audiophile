import { SHIPPING, VAT_RATE } from '@audiophile/shared'
import type { CartItem } from '../model/types'

export function calculateTotal(items: CartItem[]): number {
    return (items.reduce((sum, item) => sum + item.price * item.quantity, 0))
}

export function calculateVat(total: number): number {
    return (total - total / (1 + VAT_RATE))
}

export function calculateGrandTotal(total: number): number {
    return (total + SHIPPING)
}