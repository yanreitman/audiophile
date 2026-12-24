import { describe, expect, it } from 'vitest'
import request from 'supertest'
import app from '../../src/app'

describe('Orders API', () => {
    const orderPayload = {
        name: 'Test User',
        email: '0A2H9@example.com',
        phone: '+1234567890',
        address: 'test address',
        city: 'test city',
        country: 'test country',
        zip: '12345',
        paymentMethod: 'CASH_ON_DELIVERY',
    }

    it('POST /api/checkout/create creates an order', async () => {
        const productResponse = await request(app).get('/api/products/headphones')
        const product = productResponse.body[0]

        const response = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-create-order')
            .send({
                ...orderPayload,
                items: [{ productId: product.id, quantity: 1 }],
            })

        expect(response.status).toBe(201)
        expect(response.body).toHaveProperty('id')
        expect(response.body).toHaveProperty('status')
        expect(response.body).toHaveProperty('grandTotal')
        expect(response.body.items).toHaveLength(1)
        expect(response.body.items[0]).toHaveProperty('productId', product.id)
    })

    it('POST /api/checkout/create returns the same order for repeated requests', async () => {
        const productResponse = await request(app).get('/api/products/headphones')
        const product = productResponse.body[0]

        const payload = {
            ...orderPayload,
            email: 'idempotency@example.com',
            items: [{ productId: product.id, quantity: 1 }],
        }

        const firstResponse = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-idempotency-order')
            .send(payload)

        const secondResponse = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-idempotency-order')
            .send(payload)

        expect(firstResponse.status).toBe(201)
        expect(secondResponse.status).toBe(201)
        expect(secondResponse.body.id).toBe(firstResponse.body.id)
    })

    it('POST /api/checkout/create returns 409 when the same key is used with different data', async () => {
        const productResponse = await request(app).get('/api/products/headphones')
        const product = productResponse.body[0]

        const payload = {
            ...orderPayload,
            email: 'different-data@example.com',
            items: [{ productId: product.id, quantity: 1 }],
        }

        await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-conflict-order')
            .send(payload)

        const response = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-conflict-order')
            .send({
                ...payload,
                email: 'another@example.com',
            })

        expect(response.status).toBe(409)
        expect(response.body.message).toContain('Idempotency key')
    })

    it('POST /api/checkout/create returns 404 when products do not exist', async () => {
        const response = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-not-found-order')
            .send({
                ...orderPayload,
                items: [{ productId: 'not-existing-product', quantity: 1 }],
            })

        expect(response.status).toBe(404)
        expect(response.body.message).toContain('not found')
    })

    it('POST /api/checkout/create returns 409 when stock is not enough', async () => {
        const productResponse = await request(app).get('/api/products/headphones')
        const product = productResponse.body[0]

        const response = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-insufficient-stock-order')
            .send({
                ...orderPayload,
                email: 'stock@example.com',
                items: [{ productId: product.id, quantity: product.stock + 1 }],
            })

        expect(response.status).toBe(409)
        expect(response.body.message).toContain('Not enough stock')
    })

    it('POST /api/checkout/create returns 400 when order data is invalid', async () => {
        const response = await request(app)
            .post('/api/checkout/create')
            .set('Idempotency-Key', 'integration-invalid-order')
            .send({
                ...orderPayload,
                items: [],
            })

        expect(response.status).toBe(400)
        expect(response.body).toEqual({ message: 'Invalid order data' })
    })

    it('POST /api/checkout/create returns 400 when idempotency key is missing', async () => {
        const response = await request(app)
            .post('/api/checkout/create')
            .send({
                ...orderPayload,
                items: [{ productId: 'product-1', quantity: 1 }],
            })

        expect(response.status).toBe(400)
        expect(response.body.message).toContain('Idempotency-Key')
    })
})