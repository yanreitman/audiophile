import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import type { CheckoutCreateOrderDto } from '@audiophile/shared'
import { createOrder } from '../../src/modules/orders/orders.service.js'

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        order: {
            findUnique: vi.fn(),
        },
        product: {
            findMany: vi.fn(),
        },
        $transaction: vi.fn(),
    },
}))

vi.mock('../../src/shared/prisma.js', () => ({
    prisma: prismaMock,
}))

const payload: CheckoutCreateOrderDto = {
    name: 'John Doe',
    email: 'john@example.com',
    phone: '+123456789',
    address: 'Main Street 1',
    city: 'London',
    zip: '12345',
    country: 'UK',
    paymentMethod: 'E_MONEY',
    items: [
        {
            productId: 'product-1',
            quantity: 2,
        },
    ],
}

const product = {
    id: 'product-1',
    title: 'Headphones',
    price: 100,
    stock: 10,
}

const requestHash = createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')

const existingOrder = {
    id: 'order-1',
    status: 'PENDING',
    total: 200,
    shipping: 50,
    vat: 33.33,
    grandTotal: 250,
    requestHash,
    items: [
        {
            id: 'item-1',
            productId: 'product-1',
            quantity: 2,
            price: 100,
        },
    ],
}

const txMock = {
    order: {
        create: vi.fn(),
    },
    product: {
        updateMany: vi.fn(),
    },
}

describe('createOrder', () => {
    beforeEach(() => {
        vi.resetAllMocks()

        prismaMock.order.findUnique.mockResolvedValue(null)
        prismaMock.product.findMany.mockResolvedValue([product])

        txMock.order.create.mockResolvedValue(existingOrder)
        txMock.product.updateMany.mockResolvedValue({ count: 1 })

        prismaMock.$transaction.mockImplementation(
            async (callback: (tx: typeof txMock) => Promise<unknown>) =>
                callback(txMock),
        )
    })

    it('creates an order with a new idempotency key', async () => {
        const result = await createOrder(payload, 'key-1')

        expect(result.id).toBe('order-1')
        expect(txMock.order.create).toHaveBeenCalledTimes(1)
        expect(txMock.product.updateMany).toHaveBeenCalledTimes(1)
    })

    it('returns an existing order when the same request is repeated', async () => {
        prismaMock.order.findUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(existingOrder)

        await createOrder(payload, 'key-1')
        const result = await createOrder(payload, 'key-1')

        expect(result.id).toBe('order-1')
        expect(txMock.order.create).toHaveBeenCalledTimes(1)
        expect(txMock.product.updateMany).toHaveBeenCalledTimes(1)
    })

    it('rejects the same key with different request data', async () => {
        prismaMock.order.findUnique.mockResolvedValue({
            ...existingOrder,
            requestHash: 'different-hash',
        })

        await expect(
            createOrder(
                {
                    ...payload,
                    email: 'another@example.com',
                },
                'key-1',
            ),
        ).rejects.toThrow(
            'Idempotency key already used with different request data',
        )

        expect(txMock.order.create).not.toHaveBeenCalled()
    })

    it('rejects duplicate product IDs', async () => {
        const duplicatedPayload: CheckoutCreateOrderDto = {
            ...payload,
            items: [
                ...payload.items,
                payload.items[0],
            ],
        }

        await expect(
            createOrder(duplicatedPayload, 'key-1'),
        ).rejects.toThrow('Duplicate product IDs in order items')

        expect(prismaMock.product.findMany).not.toHaveBeenCalled()
    })

    it('does not create an order when stock is insufficient', async () => {
        prismaMock.product.findMany.mockResolvedValue([
            {
                ...product,
                stock: 1,
            },
        ])

        await expect(
            createOrder(payload, 'key-1'),
        ).rejects.toThrow('Not enough stock')

        expect(txMock.order.create).not.toHaveBeenCalled()
    })

    it('returns an existing order after a concurrent idempotency conflict', async () => {
        prismaMock.order.findUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(existingOrder)

        txMock.order.create.mockRejectedValue({
            code: 'P2002',
        })

        const result = await createOrder(payload, 'key-1')

        expect(result.id).toBe('order-1')
        expect(txMock.order.create).toHaveBeenCalledTimes(1)
        expect(txMock.product.updateMany).not.toHaveBeenCalled()
    })
})