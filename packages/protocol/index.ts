import { z } from 'zod'
const ids = z.array(z.number().int().min(0).max(51)).max(16)
const intent = z.union([
  z.object({ type: z.literal('bid'), value: z.number().int().nullable() }),
  z.object({
    type: z.literal('trump'),
    suit: z.enum(['S', 'H', 'D', 'C']).nullable(),
  }),
  z.object({ type: z.enum(['pick', 'challenge']), yes: z.boolean() }),
  z.object({ type: z.enum(['bury', 'play']), cards: ids }),
])
export const command = z.object({
  protocol: z.literal(1),
  op: z.string().uuid(),
  room: z.string().regex(/^\d{6}$/),
  round: z.number().int(),
  rev: z.number().int(),
  action: z.union([
    intent,
    z.object({
      type: z.enum([
        'ready',
        'begin',
        'fill',
        'pause',
        'auto',
        'leave',
        'close',
        'next',
      ]),
    }),
    z.object({
      type: z.enum(['remove', 'transfer']),
      target: z.number().int().min(0).max(4),
    }),
  ]),
})
export type Packet = z.infer<typeof command>
